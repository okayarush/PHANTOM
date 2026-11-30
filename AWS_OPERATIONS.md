# PHANTOM — AWS Operations Runbook

## 1. Initial Provisioning (`ap-south-1`)
1. Verify AWS CLI identity and Free-plan eligibility:
   ```bash
   aws sts get-caller-identity
   ```
2. Preview resources (dry-run by default):
   ```bash
   ./scripts/aws/provision-free-tier.sh
   ```
3. Execute provisioning after confirming Free-plan eligibility:
   ```bash
   ./scripts/aws/provision-free-tier.sh --execute
   ```
4. Bootstrap the EC2 instance (Docker, Compose, swap if needed, SSM Parameter Store `.env`):
   ```bash
   sudo ./scripts/aws/ec2-bootstrap.sh
   ```

## 2. Deployment & Database Migration
1. Copy `.env.example` to `.env` (`chmod 600 .env`) and populate generated 64-hex keys (`PHANTOM_ENVELOPE_KEY_HEX`, `PHANTOM_HMAC_KEY_HEX`), `PHANTOM_COOKIE_SECRET`, and DB passwords.
2. Start PostgreSQL and run ordered migrations (`0001`–`0004`) + least-privilege `phantom_app` grants:
   ```bash
   docker compose -f docker-compose.prod.yml up -d postgres
   ./scripts/migrate.sh
   ```
3. (Optional demo mode) Seed Aarav demo workspace:
   ```bash
   docker compose -f docker-compose.prod.yml run --rm api npx tsx scripts/seed-demo.ts
   ```
4. Deploy/update the full stack:
   ```bash
   ./scripts/aws/deploy-ec2.sh
   ```

## 3. Health, Logs & Restarts
- **Health / Readiness**: `curl -fsS http://127.0.0.1/health` and `curl -fsS http://127.0.0.1/ready`
- **Logs** (PII-free Pino structured JSON; body logging disabled):
  ```bash
  docker compose -f docker-compose.prod.yml logs -f api worker web
  ```
- **Restart a service**:
  ```bash
  docker compose -f docker-compose.prod.yml restart api worker
  ```

## 4. Backup, Restore & Rollback
- **Backup** (gzipped `pg_dump`, optional S3 SSE-AES256 upload):
  ```bash
  ./scripts/backup-db.sh
  ```
- **Restore**:
  ```bash
  ./scripts/restore-db.sh /path/to/backup.sql.gz
  ```
- **Rollback**:
  ```bash
  ./scripts/aws/rollback-ec2.sh
  ```

## 5. Cost Monitoring & Shutdown
- Set an AWS Budgets zero-spend / low-threshold alert in the `ap-south-1` / Billing console.
- To pause compute without losing EBS data: stop the EC2 instance (`aws ec2 stop-instances --region ap-south-1 --instance-ids <id>`).
- To tear down completely: `docker compose -f docker-compose.prod.yml down -v` and terminate EC2 / delete S3 backup bucket via AWS console/CLI.
