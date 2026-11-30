import * as cdk from "aws-cdk-lib";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as ecs from "aws-cdk-lib/aws-ecs";
import * as ecsPatterns from "aws-cdk-lib/aws-ecs-patterns";
import * as events from "aws-cdk-lib/aws-events";
import * as targets from "aws-cdk-lib/aws-events-targets";
import * as iam from "aws-cdk-lib/aws-iam";
import * as kms from "aws-cdk-lib/aws-kms";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as lambdaEventSources from "aws-cdk-lib/aws-lambda-event-sources";
import * as logs from "aws-cdk-lib/aws-logs";
import * as rds from "aws-cdk-lib/aws-rds";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import * as ses from "aws-cdk-lib/aws-ses";
import * as sqs from "aws-cdk-lib/aws-sqs";
import type { Construct } from "constructs";

export type PhantomEnvironmentName = "local" | "preview" | "demo" | "production";

export interface PhantomStackProps extends cdk.StackProps {
  /** Deployment environment separation (§21.2). */
  environmentName: PhantomEnvironmentName;
  /** EventBridge scheduled scan trigger; disabled by default in demo (§21.1). */
  enableScheduledScans?: boolean;
  /** Container image URI for the apps/api modular monolith on ECS Fargate. */
  apiImageUri?: string;
  /** Verified sender email or domain for SES OTP / notification delivery. */
  sesSenderEmail?: string;
}

interface ConnectorFamilySpec {
  readonly family: string;
  readonly connectors: readonly string[];
  readonly timeoutSeconds: number;
  readonly memorySizeMb: number;
  readonly needsExternalNetwork: boolean;
}

const CONNECTOR_FAMILIES: readonly ConnectorFamilySpec[] = [
  {
    family: "public-archive",
    connectors: ["planted_demo", "synthetic_dossier", "archive_cdx"],
    timeoutSeconds: 45,
    memorySizeMb: 512,
    needsExternalNetwork: true
  },
  {
    family: "domain-ct",
    connectors: ["crtsh_rdap"],
    timeoutSeconds: 30,
    memorySizeMb: 256,
    needsExternalNetwork: true
  },
  {
    family: "code-forge",
    connectors: ["github_public"],
    timeoutSeconds: 30,
    memorySizeMb: 256,
    needsExternalNetwork: true
  },
  {
    family: "breach-catalogue",
    connectors: ["hibp_email"],
    timeoutSeconds: 30,
    memorySizeMb: 256,
    needsExternalNetwork: true
  }
];

/**
 * PHANTOM v3.1 AWS Infrastructure Stack (§21.1).
 * Preserves the modular-monolith architecture while isolating connector workers,
 * encrypting all data at rest with a dedicated KMS CMK, and disabling request/response
 * body logging across CloudWatch log groups.
 */
export class PhantomStack extends cdk.Stack {
  public readonly vpc: ec2.Vpc;
  public readonly kmsKey: kms.Key;
  public readonly database: rds.DatabaseInstance;
  public readonly scanQueue: sqs.Queue;
  public readonly scanDeadLetterQueue: sqs.Queue;
  public readonly artifactBucket: s3.Bucket;
  public readonly apiService: ecsPatterns.ApplicationLoadBalancedFargateService;
  public readonly connectorFunctions: Record<string, lambda.Function>;
  public readonly scheduledScanRule: events.Rule;

  constructor(scope: Construct, id: string, props: PhantomStackProps) {
    super(scope, id, props);

    const envName = props.environmentName;
    const isProd = envName === "production";
    const removalPolicy = isProd ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY;

    // 1. KMS CMK for database, S3, SQS, Secrets Manager, and CloudWatch Logs
    this.kmsKey = new kms.Key(this, "PhantomKmsKey", {
      alias: `alias/phantom-${envName}`,
      description: `PHANTOM ${envName} CMK for RDS, S3, SQS, Secrets Manager, and CloudWatch Logs`,
      enableKeyRotation: true,
      removalPolicy
    });

    // CloudWatch Logs service principal requires KMS permissions to encrypt log groups
    this.kmsKey.addToResourcePolicy(
      new iam.PolicyStatement({
        principals: [new iam.ServicePrincipal(`logs.${this.region}.amazonaws.com`)],
        actions: [
          "kms:Encrypt*",
          "kms:Decrypt*",
          "kms:ReEncrypt*",
          "kms:GenerateDataKey*",
          "kms:Describe*"
        ],
        resources: ["*"],
        conditions: {
          ArnLike: {
            "kms:EncryptionContext:aws:logs:arn": `arn:aws:logs:${this.region}:${this.account}:*`
          }
        }
      })
    );

    // 2. VPC with public, private-egress (API + Lambdas), and private-isolated (RDS) subnets
    this.vpc = new ec2.Vpc(this, "PhantomVpc", {
      maxAzs: 2,
      natGateways: isProd ? 2 : 1,
      subnetConfiguration: [
        {
          name: "public",
          subnetType: ec2.SubnetType.PUBLIC,
          cidrMask: 24
        },
        {
          name: "private-egress",
          subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS,
          cidrMask: 24
        },
        {
          name: "private-isolated",
          subnetType: ec2.SubnetType.PRIVATE_ISOLATED,
          cidrMask: 24
        }
      ]
    });

    // 3. RDS PostgreSQL 16 (encrypted, daily backups, no public access, isolated subnets)
    const dbSecurityGroup = new ec2.SecurityGroup(this, "DatabaseSecurityGroup", {
      vpc: this.vpc,
      description: "PHANTOM PostgreSQL 16 security group (private isolated)",
      allowAllOutbound: false
    });

    this.database = new rds.DatabaseInstance(this, "PhantomPostgres", {
      engine: rds.DatabaseInstanceEngine.postgres({
        version: rds.PostgresEngineVersion.VER_16
      }),
      instanceType: ec2.InstanceType.of(
        ec2.InstanceClass.T4G,
        isProd ? ec2.InstanceSize.MEDIUM : ec2.InstanceSize.MICRO
      ),
      vpc: this.vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      securityGroups: [dbSecurityGroup],
      databaseName: "phantom",
      credentials: rds.Credentials.fromGeneratedSecret("phantom_admin", {
        secretName: `phantom/${envName}/db-credentials`,
        encryptionKey: this.kmsKey
      }),
      storageEncrypted: true,
      storageEncryptionKey: this.kmsKey,
      publiclyAccessible: false,
      multiAz: isProd,
      backupRetention: cdk.Duration.days(isProd ? 14 : 7),
      preferredBackupWindow: "21:00-22:00",
      deletionProtection: isProd,
      iamAuthentication: true,
      removalPolicy
    });

    // 4. Secrets Manager for application keys & connector API credentials
    const appSecrets = new secretsmanager.Secret(this, "PhantomAppSecrets", {
      secretName: `phantom/${envName}/app-secrets`,
      description: `PHANTOM ${envName} encryption/HMAC keys and connector credentials`,
      encryptionKey: this.kmsKey,
      generateSecretString: {
        secretStringTemplate: JSON.stringify({
          GITHUB_PUBLIC_TOKEN: "",
          HIBP_API_KEY: ""
        }),
        generateStringKey: "PHANTOM_APP_MASTER_KEY",
        excludePunctuation: true,
        passwordLength: 64
      },
      removalPolicy
    });

    // 5. Private S3 bucket for short-lived artifacts (SSE-KMS, BLOCK_ALL, 1-day lifecycle expiry)
    this.artifactBucket = new s3.Bucket(this, "ShortLivedArtifactsBucket", {
      encryption: s3.BucketEncryption.KMS,
      encryptionKey: this.kmsKey,
      bucketKeyEnabled: true,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      versioned: false,
      lifecycleRules: [
        {
          id: "expire-short-lived-artifacts-1d",
          enabled: true,
          expiration: cdk.Duration.days(1)
        }
      ],
      removalPolicy,
      autoDeleteObjects: !isProd
    });

    // 6. SQS Queue + Dead-Letter Queue (KMS encrypted)
    this.scanDeadLetterQueue = new sqs.Queue(this, "ScanJobsDlq", {
      queueName: `phantom-${envName}-scan-jobs-dlq`,
      encryption: sqs.QueueEncryption.KMS,
      encryptionMasterKey: this.kmsKey,
      retentionPeriod: cdk.Duration.days(14),
      enforceSSL: true
    });

    this.scanQueue = new sqs.Queue(this, "ScanJobsQueue", {
      queueName: `phantom-${envName}-scan-jobs`,
      encryption: sqs.QueueEncryption.KMS,
      encryptionMasterKey: this.kmsKey,
      visibilityTimeout: cdk.Duration.seconds(120),
      retentionPeriod: cdk.Duration.days(4),
      enforceSSL: true,
      deadLetterQueue: {
        queue: this.scanDeadLetterQueue,
        maxReceiveCount: 3
      }
    });

    // 7. CloudWatch Log Groups
    // IMPORTANT (N8/N12): Request and response body logging is explicitly DISABLED.
    // Only structured PII-free Pino metadata (requestId, workspaceId, route, status, latencyMs) is logged.
    const apiLogGroup = new logs.LogGroup(this, "ApiLogGroup", {
      logGroupName: `/phantom/${envName}/api`,
      encryptionKey: this.kmsKey,
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy
    });

    // 8. ECS Fargate Service for apps/api modular monolith
    const ecsCluster = new ecs.Cluster(this, "PhantomEcsCluster", {
      vpc: this.vpc,
      clusterName: `phantom-${envName}-cluster`,
      containerInsightsV2: ecs.ContainerInsights.ENHANCED
    });

    const apiImage = ecs.ContainerImage.fromRegistry(
      props.apiImageUri ?? "public.ecr.aws/docker/library/node:22-alpine"
    );

    this.apiService = new ecsPatterns.ApplicationLoadBalancedFargateService(this, "PhantomApiService", {
      cluster: ecsCluster,
      serviceName: `phantom-${envName}-api`,
      cpu: isProd ? 512 : 256,
      memoryLimitMiB: isProd ? 1024 : 512,
      desiredCount: isProd ? 2 : 1,
      publicLoadBalancer: true,
      taskSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      taskImageOptions: {
        image: apiImage,
        containerPort: 3000,
        logDriver: ecs.LogDrivers.awsLogs({
          logGroup: apiLogGroup,
          streamPrefix: "api"
        }),
        environment: {
          NODE_ENV: isProd ? "production" : "development",
          PHANTOM_ENV: envName,
          // Explicit safeguard: request/response body logging disabled in CloudWatch (N8/N12)
          LOG_BODY_CAPTURE: "false",
          LOG_LEVEL: "info",
          SCAN_QUEUE_URL: this.scanQueue.queueUrl,
          ARTIFACT_BUCKET_NAME: this.artifactBucket.bucketName,
          PHANTOM_DEMO_OTP_STUB: envName === "demo" || envName === "local" ? "true" : "false"
        },
        secrets: {
          DB_CREDENTIALS_JSON: ecs.Secret.fromSecretsManager(this.database.secret!),
          APP_SECRETS_JSON: ecs.Secret.fromSecretsManager(appSecrets)
        }
      }
    });

    // Allow API Fargate tasks to connect to PostgreSQL 16 on port 5432
    this.database.connections.allowFrom(
      this.apiService.service,
      ec2.Port.tcp(5432),
      "Allow ECS Fargate API service to connect to RDS PostgreSQL 16"
    );

    // Grant API least-privilege access to SQS send, S3 short-lived artifacts, and KMS
    this.scanQueue.grantSendMessages(this.apiService.taskDefinition.taskRole);
    this.artifactBucket.grantReadWrite(this.apiService.taskDefinition.taskRole);
    this.kmsKey.grantEncryptDecrypt(this.apiService.taskDefinition.taskRole);

    // 9. Isolated AWS Lambda functions per connector family with least-privilege IAM
    this.connectorFunctions = {};
    for (const familySpec of CONNECTOR_FAMILIES) {
      // Request/response body logging disabled in worker CloudWatch log groups (N8/N12)
      const workerLogGroup = new logs.LogGroup(this, `WorkerLogGroup-${familySpec.family}`, {
        logGroupName: `/phantom/${envName}/workers/${familySpec.family}`,
        encryptionKey: this.kmsKey,
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy
      });

      const workerRole = new iam.Role(this, `WorkerRole-${familySpec.family}`, {
        roleName: `phantom-${envName}-worker-${familySpec.family}`,
        assumedBy: new iam.ServicePrincipal("lambda.amazonaws.com"),
        description: `Least-privilege IAM role for PHANTOM connector family: ${familySpec.family}`
      });

      workerRole.addToPolicy(
        new iam.PolicyStatement({
          actions: ["logs:CreateLogStream", "logs:PutLogEvents"],
          resources: [workerLogGroup.logGroupArn]
        })
      );

      if (familySpec.needsExternalNetwork) {
        workerRole.addManagedPolicy(
          iam.ManagedPolicy.fromAwsManagedPolicyName("service-role/AWSLambdaVPCAccessExecutionRole")
        );
      }

      const fn = new lambda.Function(this, `ConnectorWorker-${familySpec.family}`, {
        functionName: `phantom-${envName}-connector-${familySpec.family}`,
        runtime: lambda.Runtime.NODEJS_22_X,
        handler: "index.handler",
        code: lambda.Code.fromInline(
          "// Placeholder handler; deploy bundled apps/workers artifact during CI/CD release.\nexports.handler = async (event) => ({ status: 'ok', records: (event.Records || []).length });\n"
        ),
        role: workerRole,
        vpc: this.vpc,
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
        timeout: cdk.Duration.seconds(familySpec.timeoutSeconds),
        memorySize: familySpec.memorySizeMb,
        logGroup: workerLogGroup,
        environment: {
          PHANTOM_ENV: envName,
          CONNECTOR_FAMILY: familySpec.family,
          ALLOWED_CONNECTORS: familySpec.connectors.join(","),
          // Request/response body logging disabled (N8/N12)
          LOG_BODY_CAPTURE: "false",
          ARTIFACT_BUCKET_NAME: this.artifactBucket.bucketName
        }
      });

      this.scanQueue.grantConsumeMessages(fn);
      this.artifactBucket.grantPut(fn);
      this.kmsKey.grantDecrypt(fn);

      // Only breach-catalogue & code-forge families need API secrets
      if (familySpec.family === "breach-catalogue" || familySpec.family === "code-forge") {
        appSecrets.grantRead(fn);
      }

      fn.addEventSource(
        new lambdaEventSources.SqsEventSource(this.scanQueue, {
          batchSize: 5,
          reportBatchItemFailures: true
        })
      );

      this.connectorFunctions[familySpec.family] = fn;
    }

    // 10. EventBridge Scheduler rule (disabled by default in demo; checks consent before enqueuing)
    this.scheduledScanRule = new events.Rule(this, "ScheduledScanRule", {
      ruleName: `phantom-${envName}-scheduled-scans`,
      description:
        "Periodic workspace-scoped scan dispatcher (disabled by default in demo; enforces consent checks before enqueuing).",
      enabled: props.enableScheduledScans ?? false,
      schedule: events.Schedule.rate(cdk.Duration.hours(24))
    });

    this.scheduledScanRule.addTarget(
      new targets.SqsQueue(this.scanQueue, {
        message: events.RuleTargetInput.fromObject({
          jobType: "scheduled_scan_sweep",
          environment: envName,
          requireActiveConsent: true
        })
      })
    );

    // 11. SES Identity configuration for transactional verification / OTP emails
    const sesIdentity = new ses.EmailIdentity(this, "PhantomSesIdentity", {
      identity: ses.Identity.email(props.sesSenderEmail ?? "noreply@phantom-demo.example")
    });

    // Stack Outputs
    new cdk.CfnOutput(this, "ApiLoadBalancerUrl", {
      value: `http://${this.apiService.loadBalancer.loadBalancerDnsName}`,
      description: "ALB endpoint for apps/api modular monolith"
    });
    new cdk.CfnOutput(this, "ScanQueueUrl", {
      value: this.scanQueue.queueUrl
    });
    new cdk.CfnOutput(this, "ArtifactBucketName", {
      value: this.artifactBucket.bucketName
    });
    new cdk.CfnOutput(this, "SesIdentityArn", {
      value: sesIdentity.emailIdentityArn
    });
  }
}
