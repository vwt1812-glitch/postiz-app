import { createHash, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

function encryptionKey() {
  if (!process.env.JWT_SECRET) throw new Error('Workspace secret storage is not configured.');
  return createHash('sha256').update('postiz-buffer-workspace:v1:' + process.env.JWT_SECRET).digest();
}

export function encryptBufferKey(workspaceId: string, value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(Buffer.from(workspaceId));
  return Buffer.concat([iv, cipher.update(value, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64');
}

export function decryptBufferKey(workspaceId: string, value: string) {
  const bytes = Buffer.from(value, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(workspaceId));
  decipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString('utf8');
}

export async function readBufferWorkspace(workspaceId: string) {
  const row = await prisma.bufferWorkspace.findUnique({ where: { organizationId: workspaceId } });
  return row ? { organizationId: row.bufferOrganizationId, apiKey: decryptBufferKey(workspaceId, row.encryptedApiKey) } : undefined;
}

export async function assertBufferAdmin(workspaceId: string, userId: string) {
  const membership = await prisma.userOrganization.findUnique({ where: { userId_organizationId: { userId, organizationId: workspaceId } } });
  if (!membership || membership.disabled || !['ADMIN', 'SUPERADMIN'].includes(membership.role)) {
    throw new Error('Only workspace administrators can configure Buffer.');
  }
}

export async function writeBufferWorkspace(workspaceId: string, userId: string, apiKey: string, bufferOrganizationId: string) {
  await assertBufferAdmin(workspaceId, userId);
  const encryptedApiKey = encryptBufferKey(workspaceId, apiKey);
  await prisma.bufferWorkspace.upsert({ where: { organizationId: workspaceId },
    create: { organizationId: workspaceId, bufferOrganizationId, encryptedApiKey },
    update: { bufferOrganizationId, encryptedApiKey } });
}
