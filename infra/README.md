# Put Dialed on your own AWS account

You don't need AWS to try Dialed. `pnpm dev` runs the whole thing on your computer for free.

If you do want it online, AWS can charge you for what you set up here. For one person it should stay under $1 a month, and you get an email if it heads past $3.

## Deploy

Install the [AWS CLI](https://aws.amazon.com/cli/) and sign in. Then pick a [region](https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-regions.html) near you and set it once. Everything after that uses it.

```sh
aws configure set region <region>
pnpm --filter @dialed/infra exec cdk bootstrap aws://<account-id>/<region>
pnpm run deploy DialedData DialedIdentity DialedApp -c alertEmail=<you@example.com>
```

The app's address is printed at the end. The regions that work are listed in [regions.ts](lib/regions.ts).

Nobody can sign up on their own, so invite yourself. AWS emails you a temporary password.

```sh
aws cognito-idp admin-create-user --user-pool-id <UserPoolId> --username <you@example.com>
```

## Turn on the AI

It starts switched off. This can take up to five minutes to work.

```sh
aws ssm put-parameter --name /dialed/ai/enabled --value true --overwrite
```

## Use your own domain

CloudFront only takes certificates from `us-east-1`, so this one goes there whichever region you picked.

```sh
pnpm --filter @dialed/infra exec cdk bootstrap aws://<account-id>/us-east-1
pnpm --filter @dialed/infra exec cdk deploy DialedCert -c domainName=<app.example.com>
```

The second command waits for you to add a DNS record, which you'll find in the AWS Certificate Manager console. Once it finishes, deploy again with your domain:

```sh
pnpm run deploy DialedData DialedIdentity DialedApp -c alertEmail=<you@example.com> -c domainName=<app.example.com> -c certificateArn=<CertificateArn>
```

Then point a CNAME for your domain at the `CloudFrontHostname` it prints.

## Train the shot-time model

This runs on your computer, with the shots you logged there. On macOS or Linux, use `ml/.venv/bin/python` instead.

```sh
python -m venv ml/.venv
ml/.venv/Scripts/python -m pip install -r ml/requirements-dev.txt
pnpm train:local --user <the name you sign in with>
```

## Remove it

```sh
pnpm --filter @dialed/infra exec cdk destroy DialedApp
```

Your journal and accounts stay. To delete those too, turn off termination protection on `DialedData` and `DialedIdentity` and destroy both. You'll still have to delete the table, bucket and user pool by hand.
