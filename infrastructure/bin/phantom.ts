import * as cdk from "aws-cdk-lib";
import { PhantomStack, type PhantomEnvironmentName } from "../lib/phantom-stack.js";

const app = new cdk.App();

const rawEnv = (app.node.tryGetContext("env") as string | undefined) ?? process.env["PHANTOM_ENV"] ?? "demo";
const environmentName: PhantomEnvironmentName =
  rawEnv === "local" || rawEnv === "preview" || rawEnv === "demo" || rawEnv === "production"
    ? rawEnv
    : "demo";

const enableScheduledScans =
  app.node.tryGetContext("enableScheduledScans") === "true" ||
  process.env["PHANTOM_ENABLE_SCHEDULED_SCANS"] === "true";

new PhantomStack(app, `PhantomStack-${environmentName}`, {
  environmentName,
  enableScheduledScans,
  apiImageUri: process.env["PHANTOM_API_IMAGE_URI"],
  sesSenderEmail: process.env["PHANTOM_SES_SENDER_EMAIL"],
  env: {
    account: process.env["CDK_DEFAULT_ACCOUNT"],
    region: process.env["CDK_DEFAULT_REGION"] ?? "ap-south-1"
  }
});
