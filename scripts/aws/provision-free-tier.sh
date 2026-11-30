#!/usr/bin/env bash
set -euo pipefail

REGION="${AWS_REGION:-ap-south-1}"
INSTANCE_TYPE="${PHANTOM_INSTANCE_TYPE:-t3.small}"
INSTANCE_NAME="${PHANTOM_INSTANCE_NAME:-phantom-prod}"
SG_NAME="${PHANTOM_SG_NAME:-phantom-web-sg}"
ROLE_NAME="${PHANTOM_IAM_ROLE:-phantom-ec2-role}"
PROFILE_NAME="${PHANTOM_INSTANCE_PROFILE:-phantom-ec2-profile}"
DRY_RUN=true

for arg in "$@"; do
  case "$arg" in
    --execute)
      DRY_RUN=false
      ;;
    --dry-run)
      DRY_RUN=true
      ;;
    -h|--help)
      echo "Usage: $0 [--dry-run | --execute]"
      echo "  Defaults to --dry-run. Pass --execute to create AWS resources in ${REGION}."
      exit 0
      ;;
    *)
      echo "Unknown argument: $arg" >&2
      exit 1
      ;;
  esac
done

run_cmd() {
  if [[ "$DRY_RUN" == "true" ]]; then
    echo "[DRY-RUN] $*"
  else
    echo "[EXEC] $*"
    "$@"
  fi
}

echo "[provision] Verifying AWS caller identity in region ${REGION} ..."
ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text)"
CALLER_ARN="$(aws sts get-caller-identity --query Arn --output text)"
echo "[provision] Account: ${ACCOUNT_ID} | Caller: ${CALLER_ARN}"
echo "[provision] Mode: $([[ "$DRY_RUN" == "true" ]] && echo 'DRY-RUN (no mutations)' || echo 'EXECUTE')"

BACKUP_BUCKET="${PHANTOM_BACKUP_S3_BUCKET:-phantom-backups-${ACCOUNT_ID}-${REGION}}"

# 1. Encrypted S3 Backup Bucket
if aws s3api head-bucket --bucket "$BACKUP_BUCKET" --region "$REGION" >/dev/null 2>&1; then
  echo "[provision] S3 bucket exists: ${BACKUP_BUCKET}"
else
  echo "[provision] Creating encrypted S3 bucket: ${BACKUP_BUCKET}"
  run_cmd aws s3api create-bucket \
    --bucket "$BACKUP_BUCKET" \
    --region "$REGION" \
    --create-bucket-configuration LocationConstraint="$REGION"
fi

run_cmd aws s3api put-public-access-block \
  --bucket "$BACKUP_BUCKET" \
  --public-access-block-configuration \
    "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true"

run_cmd aws s3api put-bucket-encryption \
  --bucket "$BACKUP_BUCKET" \
  --server-side-encryption-configuration \
    '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"},"BucketKeyEnabled":true}]}'

run_cmd aws s3api put-bucket-versioning \
  --bucket "$BACKUP_BUCKET" \
  --versioning-configuration Status=Enabled

# 2. Least-Privilege IAM Role & Instance Profile (SSM + S3 Backups only)
TRUST_POLICY='{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": {"Service": "ec2.amazonaws.com"},
    "Action": "sts:AssumeRole"
  }]
}'

S3_POLICY="{
  \"Version\": \"2012-10-17\",
  \"Statement\": [
    {
      \"Effect\": \"Allow\",
      \"Action\": [\"s3:ListBucket\"],
      \"Resource\": [\"arn:aws:s3:::${BACKUP_BUCKET}\"]
    },
    {
      \"Effect\": \"Allow\",
      \"Action\": [\"s3:PutObject\", \"s3:GetObject\"],
      \"Resource\": [\"arn:aws:s3:::${BACKUP_BUCKET}/backups/*\"]
    }
  ]
}"

if aws iam get-role --role-name "$ROLE_NAME" >/dev/null 2>&1; then
  echo "[provision] IAM role exists: ${ROLE_NAME}"
else
  echo "[provision] Creating IAM role: ${ROLE_NAME}"
  run_cmd aws iam create-role \
    --role-name "$ROLE_NAME" \
    --assume-role-policy-document "$TRUST_POLICY"
fi

run_cmd aws iam attach-role-policy \
  --role-name "$ROLE_NAME" \
  --policy-arn "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"

run_cmd aws iam put-role-policy \
  --role-name "$ROLE_NAME" \
  --policy-name "phantom-s3-backup-policy" \
  --policy-document "$S3_POLICY"

if aws iam get-instance-profile --instance-profile-name "$PROFILE_NAME" >/dev/null 2>&1; then
  echo "[provision] Instance profile exists: ${PROFILE_NAME}"
else
  echo "[provision] Creating instance profile: ${PROFILE_NAME}"
  run_cmd aws iam create-instance-profile --instance-profile-name "$PROFILE_NAME"
  run_cmd aws iam add-role-to-instance-profile \
    --instance-profile-name "$PROFILE_NAME" \
    --role-name "$ROLE_NAME"
fi

# 3. VPC & Security Group (ports 80 and 443 only; no SSH port 22)
VPC_ID="$(aws ec2 describe-vpcs \
  --region "$REGION" \
  --filters "Name=isDefault,Values=true" \
  --query "Vpcs[0].VpcId" \
  --output text)"

if [[ -z "$VPC_ID" || "$VPC_ID" == "None" ]]; then
  echo "[provision] No default VPC found in ${REGION}; creating phantom-vpc ..."
  if [[ "$DRY_RUN" == "true" ]]; then
    echo "[DRY-RUN] aws ec2 create-vpc --cidr-block 10.20.0.0/16 --region ${REGION}"
    VPC_ID="vpc-dryrun"
  else
    VPC_ID="$(aws ec2 create-vpc --cidr-block 10.20.0.0/16 --region "$REGION" --query "Vpc.VpcId" --output text)"
    aws ec2 create-tags --region "$REGION" --resources "$VPC_ID" --tags Key=Name,Value=phantom-vpc
    aws ec2 modify-vpc-attribute --region "$REGION" --vpc-id "$VPC_ID" --enable-dns-support '{"Value":true}'
    aws ec2 modify-vpc-attribute --region "$REGION" --vpc-id "$VPC_ID" --enable-dns-hostnames '{"Value":true}'
  fi
fi

SUBNET_ID="$(aws ec2 describe-subnets \
  --region "$REGION" \
  --filters "Name=vpc-id,Values=${VPC_ID}" \
  --query "Subnets[0].SubnetId" \
  --output text || true)"

SG_ID="$(aws ec2 describe-security-groups \
  --region "$REGION" \
  --filters "Name=vpc-id,Values=${VPC_ID}" "Name=group-name,Values=${SG_NAME}" \
  --query "SecurityGroups[0].GroupId" \
  --output text 2>/dev/null || true)"

if [[ -z "$SG_ID" || "$SG_ID" == "None" ]]; then
  echo "[provision] Creating security group ${SG_NAME} in ${VPC_ID} (ports 80/443 only) ..."
  if [[ "$DRY_RUN" == "true" ]]; then
    echo "[DRY-RUN] aws ec2 create-security-group --group-name ${SG_NAME} --vpc-id ${VPC_ID} --region ${REGION}"
    SG_ID="sg-dryrun"
  else
    SG_ID="$(aws ec2 create-security-group \
      --group-name "$SG_NAME" \
      --description "PHANTOM web ingress (80/443 only; SSM for admin)" \
      --vpc-id "$VPC_ID" \
      --region "$REGION" \
      --query "GroupId" \
      --output text)"
  fi
else
  echo "[provision] Security group exists: ${SG_ID}"
fi

for PORT in 80 443; do
  run_cmd aws ec2 authorize-security-group-ingress \
    --region "$REGION" \
    --group-id "$SG_ID" \
    --protocol tcp \
    --port "$PORT" \
    --cidr "0.0.0.0/0" || true
done

# 4. IMDSv2-Enforced EC2 Instance with Encrypted 25GB gp3 EBS
EXISTING_INSTANCE="$(aws ec2 describe-instances \
  --region "$REGION" \
  --filters "Name=tag:Name,Values=${INSTANCE_NAME}" "Name=instance-state-name,Values=pending,running,stopping,stopped" \
  --query "Reservations[0].Instances[0].InstanceId" \
  --output text 2>/dev/null || true)"

if [[ -n "$EXISTING_INSTANCE" && "$EXISTING_INSTANCE" != "None" ]]; then
  echo "[provision] EC2 instance already exists: ${EXISTING_INSTANCE} (${INSTANCE_NAME})"
else
  AMI_ID="$(aws ssm get-parameter \
    --region "$REGION" \
    --name "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64" \
    --query "Parameter.Value" \
    --output text)"
  echo "[provision] Launching ${INSTANCE_TYPE} with AMI ${AMI_ID}, IMDSv2 required, encrypted 25GB gp3 EBS ..."
  run_cmd aws ec2 run-instances \
    --region "$REGION" \
    --image-id "$AMI_ID" \
    --instance-type "$INSTANCE_TYPE" \
    --iam-instance-profile Name="$PROFILE_NAME" \
    --security-group-ids "$SG_ID" \
    ${SUBNET_ID:+--subnet-id "$SUBNET_ID"} \
    --metadata-options "HttpTokens=required,HttpEndpoint=enabled,HttpPutResponseHopLimit=1" \
    --block-device-mappings '[{"DeviceName":"/dev/xvda","Ebs":{"VolumeSize":25,"VolumeType":"gp3","Encrypted":true,"DeleteOnTermination":true}}]' \
    --tag-specifications "ResourceType=instance,Tags=[{Key=Name,Value=${INSTANCE_NAME}},{Key=Project,Value=PHANTOM}]"
fi

echo "[provision] Complete."
