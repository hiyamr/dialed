import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime'
import { GetParametersByPathCommand, SSMClient } from '@aws-sdk/client-ssm'
import { trace } from '@opentelemetry/api'
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda'
import { makeApi, type Provider } from '../app'
import { DynamoTable, S3Blobs } from '../aws'

const bedrock = new BedrockRuntimeClient({ maxAttempts: 2 })
const ssm = new SSMClient()
const table = new DynamoTable()
const blobs = new S3Blobs()
const modelId = process.env.BEDROCK_MODEL_ID

const provider: Provider = ({ system, user, maxTokens }) =>
  trace.getTracer('dialed').startActiveSpan('assistant.converse', async (span) => {
    try {
      const out = await bedrock.send(
        new ConverseCommand({ modelId, system: [{ text: system }], messages: [{ role: 'user', content: [{ text: user }] }], inferenceConfig: { maxTokens, temperature: 0.2 } }),
        // Covers both attempts. The function has 25 s, so there is time left to send the built-in answer.
        { abortSignal: AbortSignal.timeout(18_000) },
      )
      span.setAttributes({
        'gen_ai.request.model': modelId ?? '',
        'gen_ai.usage.input_tokens': out.usage?.inputTokens ?? 0,
        'gen_ai.usage.output_tokens': out.usage?.outputTokens ?? 0,
      })
      return out.output?.message?.content?.[0]?.text ?? ''
    } finally {
      span.end()
    }
  })

// Limits live in Parameter Store, so the AI can be switched off without a deploy.
let cached: { at: number; api: ReturnType<typeof makeApi> } | undefined
async function api() {
  if (cached && Date.now() - cached.at < 300_000) return cached.api
  let p: Record<string, string> = {}
  try {
    const out = await ssm.send(new GetParametersByPathCommand({ Path: process.env.AI_PARAMETER_PATH }))
    p = Object.fromEntries((out.Parameters ?? []).map((x) => [x.Name?.split('/').pop() ?? '', x.Value ?? '']))
  } catch (e) {
    console.error('could not read assistant settings; assistant stays off', e) // no settings, no spending
  }
  cached = {
    at: Date.now(),
    api: makeApi({
      table,
      blobs,
      enqueueExport: async () => {},
      assistant: {
        enabled: p.enabled === 'true' && !!modelId,
        provider,
        userMonthlyLimit: Number(p['user-monthly-limit'] ?? 0),
        globalMonthlyLimit: Number(p['global-monthly-limit'] ?? 0),
      },
    }),
  }
  return cached.api
}

export const handler = async (event: APIGatewayProxyEventV2WithJWTAuthorizer) => (await api())(event)
