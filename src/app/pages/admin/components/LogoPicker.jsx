// src/app/pages/admin/components/LogoPicker.jsx
import React, { useEffect, useState, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import "./LogoPicker.css";
import CMSButton from "@cms/CMSButton";
import CMSInput from "@cms/CMSInput";
import { supabase } from "@/supabaseClient";
import {
  CLUB_ASSETS_BUCKET,
  clubAssetPreviewUrl,
  formatClubAssetStorageError,
  removeClubAssetPath,
  uploadClubAsset,
} from "@/app/lib/clubAssetStorage";
import { DeleteButton } from "@cms/CMSButtonSet";
import LogoPickerConfirm from "./LogoPickerConfirm";
import { eventLogoStoragePath } from "@/app/pages/events/events-sections/eventLogo";

/**
 * LogoPicker
 *
 * - Compact chooser UI: preview + "Choose logo" button that opens a modal listing bucket files.
 * - Upload uses an explicit input ref to reliably open the file picker.
 * - Robust URL resolution for Supabase SDK variations and optional signed URLs.
 *
 * Props:
 * - bucketName string (default "logos")
 * - prefix string optional path prefix inside bucket
 * - value string current selected storage path (optional)
 * - onSelect(filePath, publicUrl) called when admin picks an existing file
 * - onUpload(filePath, publicUrl) called after a successful upload
 * - pageSize number optional default 24
 * - useSignedUrls boolean optional default false
 * - buildUploadPath function optional — stable object path (uses uploadClubAsset when set)
 * - beforeDeleteStorageFile optional async (filePath) => { allow: boolean, message?: string }
 * - resolveClearConfirmation optional async () => { title, message, confirmLabel } | { error } | null
 * - onClearSelection optional async () — run after user confirms clear
 */
export default function LogoPicker({
  bucketName = "logos",
  prefix = "",
  value = "",
  onSelect = () => {},
  onUpload = () => {},
  pageSize = 24,
  useSignedUrls = false,
  buildUploadPath = null,
  beforeDeleteStorageFile = null,
  resolveClearConfirmation = null,
  onClearSelection = null,
  previewUrlOverride = null,
  previewClassName = "",
}) {
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [deletingPath, setDeletingPath] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [alertDialog, setAlertDialog] = useState(null);

  const fileInputRef = useRef(null);

  const buildPath = (name) => (prefix ? `${prefix}/${name}` : name);

  const pathsMatch = (left, right) => {
    const a = eventLogoStoragePath(left) || left;
    const b = eventLogoStoragePath(right) || right;
    return Boolean(a && b && a === b);
  };

  const sanitizeUploadFileName = (file) =>
    (file?.name || "upload")
      .replace(/\\/g, "/")
      .split("/")
      .pop()
      .replace(/\s+/g, "_")
      .replace(/[^a-zA-Z0-9_.-]/g, "_");

  // Robust getUrlFor that handles SDK return-shape differences and logs issues
  const getUrlFor = async (filePath) => {
    if (!filePath) return null;
    try {
      if (useSignedUrls) {
        const { data, error } = await supabase.storage
          .from(bucketName)
          .createSignedUrl(filePath, 60);
        if (error) {
          console.error("LogoPicker signed url error", error);
          return null;
        }
        const signed = data?.signedURL ?? data?.signedUrl ?? null;
        if (!signed) {
          console.error("LogoPicker signed url missing for", filePath, data);
        }
        return signed;
      } else {
        const res = supabase.storage.from(bucketName).getPublicUrl(filePath);
        const publicURL = res?.publicURL ?? res?.data?.publicUrl ?? null;
        if (!publicURL) {
          console.warn("LogoPicker public url missing for", filePath, res);
        }
        return publicURL;
      }
    } catch (err) {
      console.error("LogoPicker getUrlFor error", err);
      return null;
    }
  };

  const listFiles = useCallback(async () => {
    setLoading(true);
    try {
      const path = prefix || "";
      const { data, error } = await supabase.storage
        .from(bucketName)
        .list(path, {
          limit: pageSize,
          offset: page * pageSize,
          sortBy: { column: "name", order: "asc" },
        });

      if (error) {
        console.error("LogoPicker list error", error);
        setFiles([]);
        setLoading(false);
        return;
      }

      const filtered = (data || []).filter(
        (f) =>
          f.id &&
          f.name.toLowerCase().includes(search.trim().toLowerCase())
      );

      const withUrls = await Promise.all(
        filtered.map(async (f) => {
          const filePath = buildPath(f.name);
          const cacheToken = f.updated_at || f.created_at || Date.now();
          const publicUrl =
            bucketName === CLUB_ASSETS_BUCKET
              ? clubAssetPreviewUrl(supabase, filePath, cacheToken)
              : await getUrlFor(filePath);
          return { ...f, path: filePath, publicUrl };
        })
      );

      setFiles(withUrls);
    } catch (ex) {
      console.error("LogoPicker unexpected error", ex);
      setFiles([]);
    } finally {
      setLoading(false);
    }
  }, [bucketName, prefix, page, pageSize, search, useSignedUrls]);

  const closeChooserModal = useCallback(() => {
    setModalOpen(false);
  }, []);

  // Only list files when modal opens (keeps page compact)
  useEffect(() => {
    if (modalOpen) {
      listFiles();
    }
  }, [modalOpen, listFiles]);

  useEffect(() => {
    if (!modalOpen) return undefined;

    document.body.classList.add("logo-picker-modal-open");

    const onKeyDown = (e) => {
      if (e.key === "Escape" && !confirm && !alertDialog) closeChooserModal();
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.classList.remove("logo-picker-modal-open");
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [modalOpen, closeChooserModal, confirm, alertDialog]);

  // Update preview when parent value changes
  useEffect(() => {
    if (!value) {
      setPreviewUrl(null);
      return;
    }
    if (previewUrlOverride) {
      setPreviewUrl(previewUrlOverride);
      return;
    }
    (async () => {
      if (bucketName === CLUB_ASSETS_BUCKET) {
        setPreviewUrl(clubAssetPreviewUrl(supabase, value));
        return;
      }
      const url = await getUrlFor(value);
      setPreviewUrl(url);
    })();
  }, [value, previewUrlOverride, bucketName, useSignedUrls]);

  const handleUpload = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      let filePath;
      let url;

      if (typeof buildUploadPath === "function") {
        filePath = buildUploadPath(file);
        const { publicUrl, error } = await uploadClubAsset(supabase, {
          objectPath: filePath,
          file,
          previousUrlOrPath: value,
          cacheBust: !useSignedUrls,
        });
        if (error || !publicUrl) {
          console.error("LogoPicker upload error", error);
          setAlertDialog({
            title: "Upload failed",
            message: formatClubAssetStorageError(error, "Could not upload this logo."),
          });
          setUploading(false);
          return;
        }
        url = useSignedUrls ? await getUrlFor(filePath) : publicUrl;
      } else {
        filePath = buildPath(sanitizeUploadFileName(file));

        if (bucketName === CLUB_ASSETS_BUCKET) {
          const { publicUrl, error } = await uploadClubAsset(supabase, {
            objectPath: filePath,
            file,
            previousUrlOrPath: value,
            cacheBust: !useSignedUrls,
          });
          if (error || !publicUrl) {
            console.error("LogoPicker upload error", error);
            setAlertDialog({
              title: "Upload failed",
              message: formatClubAssetStorageError(error, "Could not upload this logo."),
            });
            setUploading(false);
            return;
          }
          url = useSignedUrls ? await getUrlFor(filePath) : publicUrl;
        } else {
          const uploadOptions = { cacheControl: "3600", upsert: true };
          let { error } = await supabase.storage
            .from(bucketName)
            .upload(filePath, file, uploadOptions);

          if (error) {
            const message = String(error.message || "").toLowerCase();
            if (message.includes("already exists") || message.includes("duplicate")) {
              await supabase.storage.from(bucketName).remove([filePath]);
              ({ error } = await supabase.storage
                .from(bucketName)
                .upload(filePath, file, uploadOptions));
            }
          }

          if (error) {
            console.error("LogoPicker upload error", error);
            setUploading(false);
            return;
          }

          url = await getUrlFor(filePath);
        }
      }

      if (modalOpen) await listFiles();
      onUpload(filePath, url);
      onSelect(filePath, url);
      setPreviewUrl(url);
    } catch (ex) {
      console.error("LogoPicker upload exception", ex);
    } finally {
      setUploading(false);
    }
  };

  const handleFileInput = (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) handleUpload(f);
    e.target.value = null;
  };

  const runConfirmedAction = async () => {
    if (!confirm?.onConfirm) return;
    setConfirmBusy(true);
    try {
      await confirm.onConfirm();
      setConfirm(null);
    } catch (err) {
      console.error("LogoPicker confirmed action failed", err);
      setConfirm(null);
      setAlertDialog({
        title: "Could not remove logo",
        message: err?.message || "Something went wrong. Try again.",
      });
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleRemove = async () => {
    if (typeof resolveClearConfirmation === "function") {
      const spec = await resolveClearConfirmation();
      if (!spec) return;
      if (spec.error) {
        setAlertDialog({ title: "Cannot remove logo", message: spec.error });
        return;
      }
      setConfirm({
        title: spec.title,
        message: spec.message,
        confirmLabel: spec.confirmLabel || "Remove logo",
        onConfirm: async () => {
          if (typeof onClearSelection === "function") {
            await onClearSelection();
          }
          onSelect("", null);
          setPreviewUrl(null);
        },
      });
      return;
    }

    if (typeof onClearSelection === "function") {
      await onClearSelection();
      onSelect("", null);
      setPreviewUrl(null);
      return;
    }
    onSelect("", null);
    setPreviewUrl(null);
  };

  const deleteFileFromStorage = async (file) => {
    if (bucketName === CLUB_ASSETS_BUCKET) {
      const { error } = await removeClubAssetPath(supabase, file.path);
      if (error) {
        throw new Error(
          formatClubAssetStorageError(error, "Could not remove file from storage.")
        );
      }
    } else {
      const { error } = await supabase.storage.from(bucketName).remove([file.path]);
      if (error) {
        throw new Error("Could not remove file from storage.");
      }
    }

    if (pathsMatch(value, file.path)) {
      onSelect("", null);
      setPreviewUrl(null);
    }

    await listFiles();
  };

  const handleDeleteFromStorage = async (e, file) => {
    e.preventDefault();
    e.stopPropagation();
    if (!file?.path || deletingPath) return;

    if (typeof beforeDeleteStorageFile === "function") {
      try {
        const result = await beforeDeleteStorageFile(file.path);
        if (result && result.allow === false) {
          setAlertDialog({
            title: "Cannot remove file",
            message: result.message || "This file cannot be removed.",
          });
          return;
        }
      } catch (err) {
        console.error("LogoPicker delete check failed", err);
        setAlertDialog({
          title: "Cannot remove file",
          message: "Could not verify whether this file can be removed.",
        });
        return;
      }
    }

    const assignedHere = pathsMatch(value, file.path);
    setConfirm({
      title: "Remove file from storage?",
      message: assignedHere
        ? `"${file.name}" will be deleted and unassigned from this event. Save the event when you are finished.`
        : `"${file.name}" will be permanently deleted from storage.`,
      confirmLabel: "Remove file",
      onConfirm: async () => {
        setDeletingPath(file.path);
        try {
          await deleteFileFromStorage(file);
        } finally {
          setDeletingPath(null);
        }
      },
    });
  };

  const chooserModal =
    modalOpen &&
    createPortal(
      <div
        className="logo-picker-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="Choose a logo"
        onClick={(e) => {
          if (e.target === e.currentTarget) closeChooserModal();
        }}
      >
        <div
          className="logo-picker-sheet"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="logo-picker-sheet-header">
            <div className="logo-picker-sheet-title-row">
              <div className="logo-picker-sheet-title">Choose a logo</div>
              <button
                type="button"
                className="logo-picker-sheet-close"
                onClick={closeChooserModal}
              >
                Close
              </button>
            </div>
            <div className="logo-picker-search">
              <CMSInput
                label=""
                value={search}
                placeholder="Search filenames..."
                onChange={(v) => {
                  setSearch(v);
                  setPage(0);
                }}
              />
            </div>
          </div>

          <div className="logo-picker-sheet-body">
            <div className="logo-picker-grid">
              {loading ? (
                <div>Loading…</div>
              ) : files.length === 0 ? (
                <div style={{ color: "#6B7280" }}>No logos found</div>
              ) : (
                files.map((f) => (
                  <div
                    key={f.path}
                    className={`logo-picker-tile${pathsMatch(value, f.path) ? " logo-picker-tile--selected" : ""}`}
                    onClick={() => {
                      setPreviewUrl(f.publicUrl);
                      onSelect(f.path, f.publicUrl);
                      closeChooserModal();
                    }}
                  >
                    <div className="logo-picker-tile-thumb">
                      <img
                        src={f.publicUrl}
                        alt={f.name}
                        style={{
                          maxWidth: "100%",
                          maxHeight: "100%",
                          objectFit: "contain",
                        }}
                      />
                    </div>
                    <div className="logo-picker-tile-name">{f.name}</div>
                    <DeleteButton
                      type="button"
                      disabled={deletingPath === f.path}
                      onClick={(e) => handleDeleteFromStorage(e, f)}
                      style={{ fontSize: 11, padding: "2px 8px" }}
                    >
                      {deletingPath === f.path ? "Removing…" : "Remove"}
                    </DeleteButton>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="logo-picker-sheet-footer">
            <div className="logo-picker-page-label">Page {page + 1}</div>
            <div className="logo-picker-footer-actions">
              <CMSButton
                variant="secondary"
                onClick={async () => {
                  setPage((p) => Math.max(0, p - 1));
                  await listFiles();
                }}
                disabled={page === 0}
              >
                Prev
              </CMSButton>
              <CMSButton
                onClick={async () => {
                  setPage((p) => p + 1);
                  await listFiles();
                }}
                disabled={files.length < pageSize}
              >
                Next
              </CMSButton>
            </div>
          </div>
        </div>
      </div>,
      document.body
    );

  const confirmDialog = createPortal(
    <>
      <LogoPickerConfirm
        open={Boolean(confirm)}
        title={confirm?.title}
        message={confirm?.message}
        confirmLabel={confirm?.confirmLabel}
        busy={confirmBusy}
        onConfirm={runConfirmedAction}
        onCancel={() => {
          if (!confirmBusy) setConfirm(null);
        }}
      />
      <LogoPickerConfirm
        open={Boolean(alertDialog)}
        title={alertDialog?.title}
        message={alertDialog?.message}
        confirmLabel="OK"
        cancelLabel="Close"
        danger={false}
        onConfirm={() => setAlertDialog(null)}
        onCancel={() => setAlertDialog(null)}
      />
    </>,
    document.body
  );

  return (
    <div className="logo-picker-root">
      {confirmDialog}
      {chooserModal}
      <div className="logo-picker-main">
        <div
          className={`logo-picker-preview${previewClassName ? ` ${previewClassName}` : ""}`}
        >
          {previewUrl ? (
            <img
              src={previewUrl}
              alt="Selected logo"
              style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
            />
          ) : (
            <div style={{ color: "#6B7280", fontSize: 13 }}>No logo selected</div>
          )}
        </div>

        <div className="logo-picker-controls">
          <div className="logo-picker-hint">
            Open the logo chooser to pick a file from storage, or upload a new image.
          </div>

          <div className="logo-picker-actions">
            <button
              type="button"
              className="logo-picker-btn"
              onClick={() => {
                setModalOpen(true);
                setPage(0);
              }}
            >
              Choose logo
            </button>

            {/* Hidden input + explicit click to reliably open file dialog */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileInput}
              disabled={uploading}
              style={{ display: "none" }}
            />
            <button
              type="button"
              className="logo-picker-btn"
              onClick={() => {
                if (fileInputRef.current) fileInputRef.current.click();
              }}
              disabled={uploading}
            >
              {uploading ? "Uploading…" : "Upload new"}
            </button>

            {value ? (
              <button
                type="button"
                className="logo-picker-btn logo-picker-btn--danger"
                onClick={handleRemove}
                disabled={uploading}
              >
                Remove logo
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
