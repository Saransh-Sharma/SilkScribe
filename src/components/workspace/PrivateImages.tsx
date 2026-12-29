import { useEffect, useRef, useState, type ClipboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { commands, type PrivateImages } from "@/bindings";
import { toastError } from "@/lib/utils/toastError";
import { unwrap } from "./api";
import { toast } from "sonner";

// Rasterize only the image supplied by the paste event. No clipboard polling,
// retained file names, EXIF data, SVG, remote URLs or access to screen capture.
async function rasterize(file: File) {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  try {
    let scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    while (scale > 0) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error();
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const png = canvas.toDataURL("image/png").split(",")[1];
      if (png && png.length <= 2_796_200) return png;
      if (Math.max(canvas.width, canvas.height) <= 512) break;
      scale *= 0.72;
    }
    throw new Error();
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}

export function usePrivateImages(documentId: string) {
  const { t } = useTranslation();
  const [data, setData] = useState<PrivateImages | null>(null);
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const native = isTauri();
  useEffect(() => {
    const load = () => {
      const token = ++generation.current;
      setData(null);
      if (!native) {
        setData({ epoch: 0, images: [] });
        return;
      }
      void unwrap(commands.workspaceNoteImages(documentId, null))
        .then((value) => {
          if (generation.current === token) setData(value);
        })
        .catch((error) => {
          if (generation.current === token)
            toastError(
              t("workspace.editor.loadImages", "Could not open private images"),
              error,
            );
        });
    };
    load();
    const listener = native
      ? listen<string>("workspace-redaction", ({ payload }) => {
          if (payload === documentId) load();
        })
      : undefined;
    return () => {
      ++generation.current;
      void listener?.then((stop) => stop());
    };
  }, [documentId, native, t]);

  async function change(id: string, file?: File) {
    if (!data || busy) {
      toast.error(
        t(
          "workspace.editor.imageWait",
          "Wait for your images to load, then paste again.",
        ),
      );
      return;
    }
    const token = generation.current;
    setBusy(true);
    try {
      const png = file ? await rasterize(file) : null;
      if (token !== generation.current) return;
      const updated = native
        ? await unwrap(
            commands.workspaceNoteImages(documentId, {
              epoch: data.epoch,
              id,
              png,
            }),
          )
        : {
            epoch: 0,
            images: png
              ? [...data.images, { id, png }]
              : data.images.filter((image) => image.id !== id),
          };
      if (token === generation.current) setData(updated);
    } catch (error) {
      toastError(
        t("workspace.editor.imageError", "Could not update private images"),
        error,
      );
    } finally {
      setBusy(false);
    }
  }

  function paste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const files = Array.from(event.clipboardData.files);
    if (!files.length) return;
    event.preventDefault();
    const file = files[0];
    if (
      files.length !== 1 ||
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 16 * 1024 * 1024
    ) {
      toast.error(
        t(
          "workspace.editor.oneImage",
          "Paste one PNG, JPEG or WebP image up to 16 MB.",
        ),
      );
      return;
    }
    void change(crypto.randomUUID(), file);
  }
  const view = (
    <>
      {busy && (
        <p role="status">
          {t("workspace.editor.imageSaving", "Updating private images…")}
        </p>
      )}
      {!!data?.images.length && (
        <div className="private-images">
          <p className="ws-meta">
            {t(
              "workspace.editor.imagePrivacy",
              "Pasted images stay on this device. Redacting this meeting removes them.",
            )}
          </p>
          {data.images.map((image, index) => (
            <details key={image.id}>
              <summary>
                {t("workspace.editor.attachment", "Private image {{index}}", {
                  index: index + 1,
                })}
              </summary>
              <img
                src={"data:image/png;base64," + image.png}
                loading="lazy"
                alt={t(
                  "workspace.editor.attachment",
                  "Private image {{index}}",
                  { index: index + 1 },
                )}
              />
              <button
                type="button"
                disabled={busy}
                className="ws-text-button"
                onClick={() => void change(image.id)}
              >
                {t("workspace.editor.removeImage", "Remove private image")}
              </button>
            </details>
          ))}
        </div>
      )}
    </>
  );
  return { paste, view };
}
