import {
  type BucketLocationConstraint,
  CreateBucketCommand,
  type CreateBucketCommandInput,
  HeadBucketCommand,
  PutBucketPolicyCommand,
  PutBucketCorsCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"

const resolveEnv = (key: string) => {
  const value = process.env[key]
  if (!value) {
    throw new Error(`Missing ${key} environment variable`)
  }
  return value
}

const resolveEndpoint = (preferred?: string) => {
  if (preferred) {
    return preferred
  }
  return process.env.S3_ENDPOINT_INTERNAL?.trim() || resolveEnv("S3_ENDPOINT")
}

const resolveForcePathStyle = (endpoint: string) => {
  if (process.env.S3_FORCE_PATH_STYLE === "true") {
    return true
  }

  const lower = endpoint.toLowerCase()
  if (lower.includes("localhost") || lower.includes("minio")) {
    return true
  }

  return false
}

export function getS3Client(options?: { endpoint?: string }) {
  const endpoint = resolveEndpoint(options?.endpoint?.trim())
  const region = process.env.S3_REGION ?? "us-east-1"
  const accessKeyId = resolveEnv("S3_ACCESS_KEY")
  const secretAccessKey = resolveEnv("S3_SECRET_KEY")
  const forcePathStyle = resolveForcePathStyle(endpoint)

  return new S3Client({
    region,
    endpoint,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
    forcePathStyle,
  })
}

type BucketCacheGlobal = typeof globalThis & { __knownBuckets?: Set<string> }
const bucketCacheGlobal = globalThis as BucketCacheGlobal
const knownBuckets = bucketCacheGlobal.__knownBuckets ?? new Set<string>()
if (!bucketCacheGlobal.__knownBuckets) {
  bucketCacheGlobal.__knownBuckets = knownBuckets
}

const resolveCorsOrigins = () => {
  const appUrl = process.env.APP_URL?.trim()
  if (!appUrl) return ["*"]
  try {
    return [new URL(appUrl).origin]
  } catch {
    return ["*"]
  }
}

/**
 * Garante que o bucket existe. Policy de leitura pública e CORS só são
 * aplicados quando o próprio app cria o bucket: um bucket existente mantém a
 * configuração que o admin deu a ele (não é reaberto a cada upload).
 */
export async function ensureBucketExists(bucket: string) {
  if (knownBuckets.has(bucket)) return

  const client = getS3Client()

  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }))
    knownBuckets.add(bucket)
    return
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } })
      .$metadata?.httpStatusCode
    const name = (error as { name?: string }).name

    if (status !== 404 && name !== "NotFound" && name !== "NoSuchBucket") {
      throw error
    }

    const region = process.env.S3_REGION ?? "us-east-1"
    const createPayload: CreateBucketCommandInput =
      region === "us-east-1"
        ? { Bucket: bucket }
        : {
            Bucket: bucket,
            CreateBucketConfiguration: {
              LocationConstraint: region as BucketLocationConstraint,
            },
          }

    await client.send(new CreateBucketCommand(createPayload))
  }

  const policy = {
    Version: "2012-10-17",
    Statement: [
      {
        Sid: "PublicRead",
        Effect: "Allow",
        Principal: "*",
        Action: ["s3:GetObject"],
        Resource: [`arn:aws:s3:::${bucket}/*`],
      },
    ],
  }

  try {
    await client.send(
      new PutBucketPolicyCommand({
        Bucket: bucket,
        Policy: JSON.stringify(policy),
      })
    )
  } catch {
    // Ignore policy errors to keep presign flow working in locked-down buckets.
  }

  try {
    await client.send(
      new PutBucketCorsCommand({
        Bucket: bucket,
        CORSConfiguration: {
          CORSRules: [
            {
              AllowedHeaders: ["*"],
              AllowedMethods: ["GET", "PUT"],
              AllowedOrigins: resolveCorsOrigins(),
              ExposeHeaders: ["ETag"],
              MaxAgeSeconds: 3000,
            },
          ],
        },
      })
    )
  } catch {
    // Ignore CORS errors; MinIO can be configured manually if needed.
  }

  knownBuckets.add(bucket)
}

export async function createPresignedPutUrl({
  bucket,
  key,
  contentType,
  contentLength,
  expiresIn = 60,
}: {
  bucket: string
  key: string
  contentType: string
  /** Tamanho exato do arquivo: assinado, o storage recusa outro tamanho. */
  contentLength: number
  expiresIn?: number
}) {
  const publicEndpoint =
    process.env.S3_PUBLIC_ENDPOINT?.trim() ||
    process.env.S3_ENDPOINT?.trim()
  const client = getS3Client(
    publicEndpoint ? { endpoint: publicEndpoint } : undefined
  )
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: contentType,
    ContentLength: contentLength,
  })

  return getSignedUrl(client, command, { expiresIn })
}

export function getPublicObjectUrl({
  baseUrl,
  bucket,
  key,
}: {
  baseUrl: string
  bucket: string
  key: string
}) {
  const normalizedBase = baseUrl.replace(/\/+$/, "")
  if (normalizedBase.endsWith(`/${bucket}`)) {
    return `${normalizedBase}/${key}`
  }

  return `${normalizedBase}/${bucket}/${key}`
}
