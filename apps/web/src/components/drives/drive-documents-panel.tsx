import {
  DRIVE_DOCUMENT_CATEGORY_LABELS,
  MAX_DRIVE_PDF_BYTES,
  type DriveDetailView,
  type DriveDocumentCategory,
  type DriveDocumentView,
  type DriveDocumentVisibility,
} from '@placemd/contracts';
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  FileText,
  History,
  Lock,
  Pencil,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { Badge } from '../ui/badge.js';
import { Button } from '../ui/button.js';
import { Checkbox } from '../ui/checkbox.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog.js';
import { AlertBanner } from '../ui/feedback.js';
import { FormField } from '../ui/form-field.js';
import { Input, Textarea } from '../ui/input.js';
import { EmptyState } from '../ui/states.js';
import { ApiClientError, portalApi } from '../../lib/api.js';
import { formatDocumentBytes, formatIstDateTime } from './drive-display.js';

interface Props {
  drive: DriveDetailView;
  csrfToken: string;
  onUpdated: (next: DriveDetailView, notice: string) => void;
}

export function DriveDocumentsPanel({ drive, csrfToken, onUpdated }: Props) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [showArchived, setShowArchived] = useState(false);

  // Upload dialog
  const [uploadOpen, setUploadOpen] = useState(false);
  const [upFile, setUpFile] = useState<File | null>(null);
  const [upTitle, setUpTitle] = useState('');
  const [upDesc, setUpDesc] = useState('');
  const [upCategory, setUpCategory] = useState<DriveDocumentCategory>('JD');
  const [upVisibility, setUpVisibility] = useState<DriveDocumentVisibility>('STUDENT_VISIBLE');
  const [upIsCommon, setUpIsCommon] = useState(true);
  const [upRoleIds, setUpRoleIds] = useState<string[]>([]);
  const [upReason, setUpReason] = useState('');
  const [upError, setUpError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Replace dialog
  const [replaceTarget, setReplaceTarget] = useState<DriveDocumentView | null>(null);
  const [repFile, setRepFile] = useState<File | null>(null);
  const [repReason, setRepReason] = useState('');
  const [repError, setRepError] = useState<string | null>(null);
  const [replacing, setReplacing] = useState(false);

  // Edit metadata / role association dialog
  const [editTarget, setEditTarget] = useState<DriveDocumentView | null>(null);
  const [edTitle, setEdTitle] = useState('');
  const [edDesc, setEdDesc] = useState('');
  const [edCategory, setEdCategory] = useState<DriveDocumentCategory>('JD');
  const [edVisibility, setEdVisibility] = useState<DriveDocumentVisibility>('STUDENT_VISIBLE');
  const [edIsCommon, setEdIsCommon] = useState(true);
  const [edRoleIds, setEdRoleIds] = useState<string[]>([]);
  const [edReason, setEdReason] = useState('');
  const [edError, setEdError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Archive dialog
  const [archiveTarget, setArchiveTarget] = useState<DriveDocumentView | null>(null);
  const [archReason, setArchReason] = useState('');
  const [archError, setArchError] = useState<string | null>(null);
  const [archiving, setArchiving] = useState(false);

  // Authorized PDF Preview dialog
  const [previewTarget, setPreviewTarget] = useState<{
    doc: DriveDocumentView;
    versionNo: number;
    filename: string;
  } | null>(null);

  const docs = drive.documents.filter((d) => showArchived || d.status === 'ACTIVE');
  const commonDocs = docs.filter((d) => d.isDriveCommon);
  const roleDocs = docs.filter((d) => !d.isDriveCommon);
  const archivedCount = drive.documents.filter((d) => d.status === 'ARCHIVED').length;

  function toggleExpand(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function openUpload(presetRoleId?: string) {
    setUpFile(null);
    setUpTitle('');
    setUpDesc('');
    setUpCategory('JD');
    setUpVisibility('STUDENT_VISIBLE');
    setUpIsCommon(!presetRoleId);
    setUpRoleIds(presetRoleId ? [presetRoleId] : []);
    setUpReason('');
    setUpError(null);
    setUploadOpen(true);
  }

  function openEdit(doc: DriveDocumentView) {
    setEditTarget(doc);
    setEdTitle(doc.title);
    setEdDesc(doc.description ?? '');
    setEdCategory(doc.category);
    setEdVisibility(doc.visibility);
    setEdIsCommon(doc.isDriveCommon);
    setEdRoleIds([...doc.linkedRoleIds]);
    setEdReason('');
    setEdError(null);
  }

  function toggleRoleSelection(
    list: string[],
    setList: (next: string[]) => void,
    roleId: string,
  ) {
    setList(list.includes(roleId) ? list.filter((id) => id !== roleId) : [...list, roleId]);
  }

  async function handleUpload() {
    if (!upFile) {
      setUpError('Choose a PDF file from your device.');
      return;
    }
    if (upFile.size > MAX_DRIVE_PDF_BYTES) {
      setUpError('PDF exceeds the 10 MB upload limit.');
      return;
    }
    if (upTitle.trim().length < 2) {
      setUpError('Enter a document title (at least 2 characters).');
      return;
    }
    if (!upIsCommon && upRoleIds.length === 0) {
      setUpError('Mark the document as Drive-common or link at least one role.');
      return;
    }
    setUploading(true);
    setUpError(null);
    try {
      const updated = await portalApi.uploadDriveDocument(
        drive.id,
        {
          title: upTitle.trim(),
          originalFilename: upFile.name,
          description: upDesc.trim() || null,
          category: upCategory,
          visibility: upVisibility,
          isDriveCommon: upIsCommon,
          roleIds: upRoleIds,
          changeReason: upReason.trim() || null,
        },
        upFile,
        csrfToken,
      );
      setUploadOpen(false);
      onUpdated(updated, `Uploaded "${upTitle.trim()}" (${upFile.name}).`);
    } catch (err) {
      setUpError(err instanceof ApiClientError ? err.message : 'Unable to upload PDF.');
    } finally {
      setUploading(false);
    }
  }

  async function handleReplace() {
    if (!replaceTarget) return;
    if (!repFile) {
      setRepError('Select the replacement PDF file.');
      return;
    }
    if (repReason.trim().length < 5) {
      setRepError('Provide a short reason for replacing this document (at least 5 characters).');
      return;
    }
    setReplacing(true);
    setRepError(null);
    try {
      const updated = await portalApi.replaceDriveDocument(
        drive.id,
        replaceTarget.id,
        {
          expectedVersion: replaceTarget.version,
          originalFilename: repFile.name,
          changeReason: repReason.trim(),
        },
        repFile,
        csrfToken,
      );
      const title = replaceTarget.title;
      setReplaceTarget(null);
      setRepFile(null);
      setRepReason('');
      onUpdated(updated, `Replaced "${title}" with a new version (previous version preserved).`);
    } catch (err) {
      setRepError(err instanceof ApiClientError ? err.message : 'Unable to replace PDF.');
    } finally {
      setReplacing(false);
    }
  }

  async function handleSaveEdit() {
    if (!editTarget) return;
    if (!edIsCommon && edRoleIds.length === 0) {
      setEdError('Mark as Drive-common or keep at least one linked role.');
      return;
    }
    setSavingEdit(true);
    setEdError(null);
    try {
      const updated = await portalApi.updateDriveDocument(
        drive.id,
        editTarget.id,
        {
          expectedVersion: editTarget.version,
          title: edTitle.trim(),
          description: edDesc.trim() || null,
          category: edCategory,
          visibility: edVisibility,
          isDriveCommon: edIsCommon,
          roleIds: edRoleIds,
          changeReason: edReason.trim() || undefined,
        },
        csrfToken,
      );
      setEditTarget(null);
      onUpdated(updated, 'Document details updated.');
    } catch (err) {
      setEdError(err instanceof ApiClientError ? err.message : 'Unable to update document.');
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleArchive() {
    if (!archiveTarget) return;
    if (archReason.trim().length < 5) {
      setArchError('Provide a reason for archiving (at least 5 characters).');
      return;
    }
    setArchiving(true);
    setArchError(null);
    try {
      const updated = await portalApi.archiveDriveDocument(
        drive.id,
        archiveTarget.id,
        { expectedVersion: archiveTarget.version, reason: archReason.trim() },
        csrfToken,
      );
      const title = archiveTarget.title;
      setArchiveTarget(null);
      setArchReason('');
      onUpdated(updated, `Archived "${title}". Historical PDF versions remain preserved.`);
    } catch (err) {
      setArchError(err instanceof ApiClientError ? err.message : 'Unable to archive document.');
    } finally {
      setArchiving(false);
    }
  }

  function renderDocCard(doc: DriveDocumentView) {
    const activeVer = doc.versions.find((v) => v.versionNo === doc.activeVersionNo) ?? doc.versions[0];
    const expanded = expandedIds.has(doc.id);

    return (
      <article
        key={doc.id}
        className="rounded-lg border border-civic-border-soft bg-white p-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <FileText className="h-4 w-4 shrink-0 text-civic-sapphire-dark" aria-hidden="true" />
              <h4 className="text-sm font-bold text-civic-ink">{doc.title}</h4>
              <Badge tone="neutral">{DRIVE_DOCUMENT_CATEGORY_LABELS[doc.category]}</Badge>
              {doc.visibility === 'INTERNAL_ONLY' ? (
                <Badge tone="warning">
                  <Lock className="mr-1 h-3 w-3" aria-hidden="true" />
                  Internal Only
                </Badge>
              ) : (
                <Badge tone="teal">Student-Visible</Badge>
              )}
              {doc.status === 'ARCHIVED' ? <Badge tone="neutral">Archived</Badge> : null}
            </div>
            {doc.description ? (
              <p className="text-xs text-civic-muted">{doc.description}</p>
            ) : null}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-civic-subtle-text">
              <span>
                {doc.isDriveCommon && doc.linkedRoleTitles.length > 0
                  ? `Common + ${doc.linkedRoleTitles.join(', ')}`
                  : doc.isDriveCommon
                    ? 'Applies to all roles in this drive'
                    : `Linked roles: ${doc.linkedRoleTitles.join(', ') || 'None'}`}
              </span>
              {activeVer ? (
                <span className="font-mono text-[11px]">
                  v{activeVer.versionNo} · {activeVer.originalFilename} ·{' '}
                  {formatDocumentBytes(activeVer.byteSize)}
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeVer ? (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setPreviewTarget({
                      doc,
                      versionNo: activeVer.versionNo,
                      filename: activeVer.originalFilename,
                    })
                  }
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  Preview
                </Button>
                <a
                  href={portalApi.getDriveDocumentDownloadUrl(
                    drive.id,
                    doc.id,
                    activeVer.versionNo,
                  )}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-civic-border bg-white px-2.5 text-xs font-semibold text-civic-ink hover:bg-civic-surface-subtle"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Download
                </a>
              </>
            ) : null}
            {drive.canManageDocuments && drive.status !== 'CANCELLED' && doc.status === 'ACTIVE' ? (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setReplaceTarget(doc);
                    setRepFile(null);
                    setRepReason('');
                    setRepError(null);
                  }}
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Replace PDF
                </Button>
                <Button size="sm" variant="ghost" onClick={() => openEdit(doc)}>
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  Edit
                </Button>
              </>
            ) : null}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-civic-border-hairline pt-2.5">
          <button
            type="button"
            onClick={() => toggleExpand(doc.id)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-civic-sapphire-dark hover:underline"
          >
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            Version history ({doc.versions.length})
          </button>

          {drive.canManageDocuments && drive.status !== 'CANCELLED' && doc.status === 'ACTIVE' ? (
            <button
              type="button"
              onClick={() => {
                setArchiveTarget(doc);
                setArchReason('');
                setArchError(null);
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-status-danger-fg hover:underline"
            >
              <Archive className="h-3.5 w-3.5" aria-hidden="true" />
              Archive document
            </button>
          ) : null}
        </div>

        {expanded ? (
          <ul className="mt-2.5 divide-y divide-civic-border-hairline rounded-md border border-civic-border-hairline bg-civic-surface-subtle">
            {doc.versions.map((ver) => (
              <li key={ver.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-civic-ink">
                    Version {ver.versionNo}
                    {ver.versionNo === doc.activeVersionNo ? (
                      <span className="ml-1.5 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-900">
                        Current
                      </span>
                    ) : (
                      <span className="ml-1.5 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                        Previous
                      </span>
                    )}
                    <span className="ml-2 font-mono text-[11px] font-normal text-civic-subtle-text">
                      {ver.originalFilename} · {formatDocumentBytes(ver.byteSize)}
                    </span>
                  </p>
                  <p className="text-[11px] text-civic-muted">
                    {ver.changeReason || 'Uploaded PDF'} · {ver.uploadedByName}
                    {ver.uploadedByStatus !== 'ACTIVE' ? ' (Inactive account)' : ''} ·{' '}
                    <span className="font-mono">{formatIstDateTime(ver.uploadedAt)}</span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewTarget({ doc, versionNo: ver.versionNo, filename: ver.originalFilename })
                    }
                    className="text-xs font-semibold text-civic-sapphire-dark hover:underline"
                  >
                    Preview
                  </button>
                  <a
                    href={portalApi.getDriveDocumentDownloadUrl(drive.id, doc.id, ver.versionNo)}
                    className="text-xs font-semibold text-civic-ink hover:underline"
                  >
                    Download
                  </a>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </article>
    );
  }

  return (
    <section aria-label="PDF Job Descriptions and Supporting Documents" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-civic-ink">
            Documents &amp; PDF Job Descriptions ({docs.length})
          </h3>
          <p className="text-xs text-civic-muted">
            Upload direct PDF files (max 10 MB) as common drive JDs, role-specific JDs, combined
            multi-role PDFs, or internal supporting sheets. Replaced files stay preserved in version
            history.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {archivedCount > 0 ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setShowArchived((v) => !v)}
            >
              {showArchived ? 'Hide Archived' : `Show Archived (${archivedCount})`}
            </Button>
          ) : null}
          {drive.canManageDocuments && drive.status !== 'CANCELLED' ? (
            <Button size="sm" variant="primary" onClick={() => openUpload()}>
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Upload PDF
            </Button>
          ) : null}
        </div>
      </div>

      {!drive.confidentialContactsVisible ? (
        <AlertBanner tone="info" title="Visibility boundary">
          Only student-visible documents are shown in this view. Internal-only recruiter documents
          are restricted to assigned coordinators and administrators.
        </AlertBanner>
      ) : null}

      {docs.length === 0 ? (
        <div className="rounded-lg border border-civic-border-soft bg-white p-6">
          <EmptyState
            title="No PDF documents attached yet"
            description="Textual job descriptions inside each role remain valid. Upload a PDF JD or supporting document directly from your device whenever available."
          />
        </div>
      ) : (
        <div className="space-y-4">
          {commonDocs.length > 0 ? (
            <div className="space-y-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-civic-subtle-text">
                Common Drive-Level Attachments ({commonDocs.length})
              </p>
              {commonDocs.map(renderDocCard)}
            </div>
          ) : null}
          {roleDocs.length > 0 ? (
            <div className="space-y-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-civic-subtle-text">
                Role-Specific &amp; Multi-Role Attachments ({roleDocs.length})
              </p>
              {roleDocs.map(renderDocCard)}
            </div>
          ) : null}
        </div>
      )}

      {/* Upload PDF Dialog */}
      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Upload PDF Document</DialogTitle>
            <DialogDescription>
              Direct device upload (PDF only, max 10 MB). Files are stored privately outside public
              web directories.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3.5 py-2">
            {upError ? <AlertBanner tone="danger">{upError}</AlertBanner> : null}
            <FormField label="PDF File" id="doc-up-file" required>
              <input
                ref={fileInputRef}
                id="doc-up-file"
                type="file"
                accept="application/pdf,.pdf"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  setUpFile(f);
                  if (f && !upTitle.trim()) {
                    setUpTitle(f.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim());
                  }
                }}
                className="block w-full rounded-md border border-civic-border bg-white px-3 py-2 text-xs text-civic-ink file:mr-3 file:rounded file:border-0 file:bg-civic-surface-subtle file:px-2.5 file:py-1 file:text-xs file:font-semibold"
              />
              {upFile ? (
                <p className="mt-1 font-mono text-[11px] text-civic-subtle-text">
                  Selected: {upFile.name} ({formatDocumentBytes(upFile.size)})
                </p>
              ) : null}
            </FormField>

            <FormField label="Document Title" id="doc-up-title" required>
              <Input
                id="doc-up-title"
                value={upTitle}
                onChange={(e) => setUpTitle(e.target.value)}
                placeholder="e.g., Campus Hiring Brochure 2027"
              />
            </FormField>

            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Document Type" id="doc-up-cat">
                <select
                  id="doc-up-cat"
                  value={upCategory}
                  onChange={(e) => setUpCategory(e.target.value as DriveDocumentCategory)}
                  className="h-9 w-full rounded-md border border-civic-border bg-white px-2.5 text-sm text-civic-ink"
                >
                  {Object.entries(DRIVE_DOCUMENT_CATEGORY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Visibility" id="doc-up-vis">
                <select
                  id="doc-up-vis"
                  value={upVisibility}
                  onChange={(e) => setUpVisibility(e.target.value as DriveDocumentVisibility)}
                  className="h-9 w-full rounded-md border border-civic-border bg-white px-2.5 text-sm text-civic-ink"
                >
                  <option value="STUDENT_VISIBLE">Student-Visible</option>
                  <option value="INTERNAL_ONLY">Internal Only (Assigned Staff)</option>
                </select>
              </FormField>
            </div>

            <div className="rounded-md border border-civic-border-soft bg-civic-surface-subtle p-3 space-y-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-civic-ink">
                <Checkbox
                  checked={upIsCommon}
                  onCheckedChange={(v) => setUpIsCommon(Boolean(v))}
                />
                Common drive-level attachment (applies across this drive)
              </label>
              {drive.roles.length > 0 ? (
                <div className="pt-1">
                  <p className="mb-1.5 text-[11px] font-semibold text-civic-subtle-text">
                    {upIsCommon
                      ? 'Optional: also tag specific roles (for combined JD PDFs)'
                      : 'Select one or more roles for this PDF'}
                  </p>
                  <div className="space-y-1">
                    {drive.roles.map((r) => (
                      <label key={r.id} className="flex items-center gap-2 text-xs text-civic-ink">
                        <Checkbox
                          checked={upRoleIds.includes(r.id)}
                          onCheckedChange={() =>
                            toggleRoleSelection(upRoleIds, setUpRoleIds, r.id)
                          }
                        />
                        {r.title}
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <FormField label="Short Description (optional)" id="doc-up-desc">
              <Textarea
                id="doc-up-desc"
                rows={2}
                value={upDesc}
                onChange={(e) => setUpDesc(e.target.value)}
                placeholder="Brief note on what this PDF contains."
              />
            </FormField>

            <FormField label="Upload Note (optional)" id="doc-up-reason">
              <Input
                id="doc-up-reason"
                value={upReason}
                onChange={(e) => setUpReason(e.target.value)}
                placeholder="e.g., Initial JD packet received from recruiter"
              />
            </FormField>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setUploadOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" loading={uploading} onClick={() => void handleUpload()}>
              Upload PDF
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Replace PDF Dialog */}
      <Dialog open={Boolean(replaceTarget)} onOpenChange={(o) => !o && setReplaceTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Replace PDF — {replaceTarget?.title}</DialogTitle>
            <DialogDescription>
              Uploads Version {(replaceTarget?.activeVersionNo ?? 0) + 1}. Earlier versions remain
              permanently preserved for audit and historical reference.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            {repError ? <AlertBanner tone="danger">{repError}</AlertBanner> : null}
            <FormField label="New PDF File" id="doc-rep-file" required>
              <input
                id="doc-rep-file"
                type="file"
                accept="application/pdf,.pdf"
                onChange={(e) => setRepFile(e.target.files?.[0] ?? null)}
                className="block w-full rounded-md border border-civic-border bg-white px-3 py-2 text-xs text-civic-ink"
              />
            </FormField>
            <FormField label="Reason for Replacement" id="doc-rep-reason" required>
              <Textarea
                id="doc-rep-reason"
                rows={2}
                value={repReason}
                onChange={(e) => setRepReason(e.target.value)}
                placeholder="e.g., Updated salary breakup and interview format from recruiter."
              />
            </FormField>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setReplaceTarget(null)}>
              Cancel
            </Button>
            <Button variant="primary" loading={replacing} onClick={() => void handleReplace()}>
              Save New Version
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Metadata / Role Links Dialog */}
      <Dialog open={Boolean(editTarget)} onOpenChange={(o) => !o && setEditTarget(null)}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Document Details</DialogTitle>
            <DialogDescription>
              Update title, visibility, or linked roles without altering stored PDF versions.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            {edError ? <AlertBanner tone="danger">{edError}</AlertBanner> : null}
            <FormField label="Title" id="doc-ed-title" required>
              <Input id="doc-ed-title" value={edTitle} onChange={(e) => setEdTitle(e.target.value)} />
            </FormField>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Category" id="doc-ed-cat">
                <select
                  id="doc-ed-cat"
                  value={edCategory}
                  onChange={(e) => setEdCategory(e.target.value as DriveDocumentCategory)}
                  className="h-9 w-full rounded-md border border-civic-border bg-white px-2.5 text-sm text-civic-ink"
                >
                  {Object.entries(DRIVE_DOCUMENT_CATEGORY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Visibility" id="doc-ed-vis">
                <select
                  id="doc-ed-vis"
                  value={edVisibility}
                  onChange={(e) => setEdVisibility(e.target.value as DriveDocumentVisibility)}
                  className="h-9 w-full rounded-md border border-civic-border bg-white px-2.5 text-sm text-civic-ink"
                >
                  <option value="STUDENT_VISIBLE">Student-Visible</option>
                  <option value="INTERNAL_ONLY">Internal Only</option>
                </select>
              </FormField>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-civic-ink">
              <Checkbox checked={edIsCommon} onCheckedChange={(v) => setEdIsCommon(Boolean(v))} />
              Common drive-level attachment
            </label>
            {drive.roles.length > 0 ? (
              <div className="space-y-1 rounded-md border border-civic-border-soft bg-civic-surface-subtle p-3">
                {drive.roles.map((r) => (
                  <label key={r.id} className="flex items-center gap-2 text-xs text-civic-ink">
                    <Checkbox
                      checked={edRoleIds.includes(r.id)}
                      onCheckedChange={() => toggleRoleSelection(edRoleIds, setEdRoleIds, r.id)}
                    />
                    {r.title}
                  </label>
                ))}
              </div>
            ) : null}
            <FormField label="Description" id="doc-ed-desc">
              <Textarea id="doc-ed-desc" rows={2} value={edDesc} onChange={(e) => setEdDesc(e.target.value)} />
            </FormField>
            <FormField label="Change Reason (optional)" id="doc-ed-reason">
              <Input id="doc-ed-reason" value={edReason} onChange={(e) => setEdReason(e.target.value)} />
            </FormField>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setEditTarget(null)}>
              Cancel
            </Button>
            <Button variant="primary" loading={savingEdit} onClick={() => void handleSaveEdit()}>
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Archive Document Dialog */}
      <Dialog open={Boolean(archiveTarget)} onOpenChange={(o) => !o && setArchiveTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Archive Document — {archiveTarget?.title}</DialogTitle>
            <DialogDescription>
              Hides the document from active listings while keeping every uploaded version intact
              for historical reference.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            {archError ? <AlertBanner tone="danger">{archError}</AlertBanner> : null}
            <FormField label="Reason for Archiving" id="doc-arch-reason" required>
              <Textarea
                id="doc-arch-reason"
                rows={2}
                value={archReason}
                onChange={(e) => setArchReason(e.target.value)}
                placeholder="e.g., Superseded by updated brochure packet."
              />
            </FormField>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setArchiveTarget(null)}>
              Keep Active
            </Button>
            <Button variant="destructive" loading={archiving} onClick={() => void handleArchive()}>
              Confirm Archive
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Authorized In-Browser PDF Preview Dialog */}
      <Dialog open={Boolean(previewTarget)} onOpenChange={(o) => !o && setPreviewTarget(null)}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>
              {previewTarget?.doc.title} — Version {previewTarget?.versionNo}
            </DialogTitle>
            <DialogDescription>
              <span className="font-mono text-xs">{previewTarget?.filename}</span> · Private
              authenticated preview (not cached publicly).
            </DialogDescription>
          </DialogHeader>
          {previewTarget ? (
            <div className="space-y-3">
              <iframe
                title={`PDF preview: ${previewTarget.doc.title} v${previewTarget.versionNo}`}
                src={portalApi.getDriveDocumentPreviewUrl(
                  drive.id,
                  previewTarget.doc.id,
                  previewTarget.versionNo,
                )}
                className="h-[62vh] w-full rounded-md border border-civic-border-soft bg-slate-100"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-civic-subtle-text">
                  If the browser PDF viewer is unavailable, use Download to open locally.
                </span>
                <div className="flex items-center gap-2">
                  <a
                    href={portalApi.getDriveDocumentDownloadUrl(
                      drive.id,
                      previewTarget.doc.id,
                      previewTarget.versionNo,
                    )}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border border-civic-border bg-white px-3 text-xs font-semibold text-civic-ink hover:bg-civic-surface-subtle"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download PDF
                  </a>
                  <Button variant="secondary" onClick={() => setPreviewTarget(null)}>
                    Close Preview
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </section>
  );
}
