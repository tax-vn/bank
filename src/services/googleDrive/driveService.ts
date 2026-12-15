import type { BackupPayload } from '../../types';
import { backupService } from '../storage/backupService';
import { clearCachedAccessToken, getAccessToken } from '../firebase/firebase';

export class DriveAuthError extends Error {
  constructor(message = 'Phiên kết nối Google Drive đã hết hạn. Vui lòng đăng nhập lại bằng Google.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export type DriveFileFilter = 'EXCEL_SHEETS' | 'JSON_BACKUPS' | 'ALL';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const GOOGLE_SHEET_MIME = 'application/vnd.google-apps.spreadsheet';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

function requireAccessToken(): string {
  const token = getAccessToken();
  if (!token) {
    throw new DriveAuthError();
  }
  return token;
}

async function driveFetch(url: string, init?: RequestInit): Promise<Response> {
  const token = requireAccessToken();
  const headers = new Headers(init?.headers || {});
  headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(url, { ...init, headers });
  if (response.status === 401) {
    clearCachedAccessToken();
    throw new DriveAuthError();
  }
  if (!response.ok) {
    let detail = '';
    try {
      const errJson = await response.json();
      detail = errJson?.error?.message || '';
    } catch {
      // ignore non-JSON body
    }
    throw new Error(detail || `Lỗi Google Drive API (HTTP ${response.status}).`);
  }
  return response;
}

function escapeDriveQueryString(input: string): string {
  return input.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export async function listDriveFiles(options: {
  queryText?: string;
  filter?: DriveFileFilter;
  pageSize?: number;
  folderId?: string;
}): Promise<DriveFileItem[]> {
  const { queryText = '', filter = 'ALL', pageSize = 40, folderId } = options;
  const clauses: string[] = ['trashed = false', `mimeType != '${FOLDER_MIME}'`];

  if (folderId) {
    clauses.push(`'${escapeDriveQueryString(folderId)}' in parents`);
  }

  if (filter === 'EXCEL_SHEETS') {
    clauses.push(
      `(` +
        `mimeType = '${XLSX_MIME}' or ` +
        `mimeType = 'application/vnd.ms-excel' or ` +
        `mimeType = 'text/csv' or ` +
        `mimeType = '${GOOGLE_SHEET_MIME}' or ` +
        `name contains '.xlsx' or name contains '.xls' or name contains '.csv'` +
        `)`
    );
  } else if (filter === 'JSON_BACKUPS') {
    clauses.push(`(mimeType = 'application/json' or name contains '.json')`);
  }

  const trimmedQuery = queryText.trim();
  if (trimmedQuery) {
    clauses.push(`name contains '${escapeDriveQueryString(trimmedQuery)}'`);
  }

  const params = new URLSearchParams({
    q: clauses.join(' and '),
    pageSize: String(Math.min(100, Math.max(1, pageSize))),
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,mimeType,size,modifiedTime,webViewLink)',
  });

  const res = await driveFetch(`${DRIVE_API_BASE}/files?${params.toString()}`);
  const data = (await res.json()) as { files?: DriveFileItem[] };
  return Array.isArray(data.files) ? data.files : [];
}

export async function downloadDriveSpreadsheetAsFile(item: DriveFileItem): Promise<File> {
  const isGoogleSheet = item.mimeType === GOOGLE_SHEET_MIME;
  const url = isGoogleSheet
    ? `${DRIVE_API_BASE}/files/${encodeURIComponent(item.id)}/export?mimeType=${encodeURIComponent(XLSX_MIME)}`
    : `${DRIVE_API_BASE}/files/${encodeURIComponent(item.id)}?alt=media`;

  const res = await driveFetch(url);
  const blob = await res.blob();
  const safeName = isGoogleSheet && !item.name.toLowerCase().endsWith('.xlsx')
    ? `${item.name}.xlsx`
    : item.name;

  return new File([blob], safeName, {
    type: isGoogleSheet ? XLSX_MIME : item.mimeType || XLSX_MIME,
  });
}

export async function downloadDriveJsonBackup(fileId: string): Promise<BackupPayload> {
  const res = await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`
  );
  const text = await res.text();
  const parsed = JSON.parse(text);
  return backupService.validatePayload(parsed);
}

export async function ensureAppDriveFolder(
  folderName = 'SoNganHangPro_Data'
): Promise<{ id: string; name: string }> {
  const q = `mimeType = '${FOLDER_MIME}' and name = '${escapeDriveQueryString(folderName)}' and trashed = false`;
  const params = new URLSearchParams({
    q,
    pageSize: '1',
    fields: 'files(id,name)',
  });

  const listRes = await driveFetch(`${DRIVE_API_BASE}/files?${params.toString()}`);
  const listData = (await listRes.json()) as { files?: { id: string; name: string }[] };
  if (listData.files && listData.files.length > 0) {
    return listData.files[0];
  }

  const createRes = await driveFetch(`${DRIVE_API_BASE}/files?fields=id,name`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: folderName,
      mimeType: FOLDER_MIME,
    }),
  });
  return (await createRes.json()) as { id: string; name: string };
}

export async function findDriveFileByName(
  fileName: string,
  folderId?: string
): Promise<DriveFileItem | null> {
  const clauses = [
    `name = '${escapeDriveQueryString(fileName)}'`,
    'trashed = false',
  ];
  if (folderId) {
    clauses.push(`'${escapeDriveQueryString(folderId)}' in parents`);
  }
  const params = new URLSearchParams({
    q: clauses.join(' and '),
    pageSize: '1',
    fields: 'files(id,name,mimeType,size,modifiedTime,webViewLink)',
  });
  const res = await driveFetch(`${DRIVE_API_BASE}/files?${params.toString()}`);
  const data = (await res.json()) as { files?: DriveFileItem[] };
  return data.files?.[0] ?? null;
}

export async function uploadBlobToDrive(options: {
  fileName: string;
  blob: Blob;
  mimeType: string;
  folderId?: string;
  overwriteFileId?: string;
}): Promise<DriveFileItem> {
  const { fileName, blob, mimeType, folderId, overwriteFileId } = options;

  const metadata: Record<string, unknown> = {
    name: fileName,
    mimeType,
  };
  if (folderId && !overwriteFileId) {
    metadata.parents = [folderId];
  }

  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json;charset=UTF-8' })
  );
  form.append('file', blob, fileName);

  const url = overwriteFileId
    ? `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(overwriteFileId)}?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink`
    : `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink`;

  const res = await driveFetch(url, {
    method: overwriteFileId ? 'PATCH' : 'POST',
    body: form,
  });

  return (await res.json()) as DriveFileItem;
}

export async function deleteDriveFile(fileId: string): Promise<void> {
  await driveFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
  });
}

export function formatDriveFileSize(sizeStr?: string): string {
  const bytes = Number(sizeStr);
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
