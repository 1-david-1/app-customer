import { useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IMAGE_ACCEPT, ImageValidationError, prepareImageForUpload } from "@/lib/image-upload";
import { INQUIRY_LIMITS } from "@/lib/inquiry-intake";

function toDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Das Foto konnte nicht gelesen werden."));
    reader.readAsDataURL(file);
  });
}

/** Wählt bis zu drei Fotos, verkleinert sie im Browser zu JPEG und liefert sie als Daten-URLs. */
export function InquiryPhotoPicker({
  photos,
  onChange,
  disabled,
}: {
  photos: string[];
  onChange: (photos: string[]) => void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const max = INQUIRY_LIMITS.photos;

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setBusy(true);
    setProblem(null);
    const next = [...photos];
    try {
      for (const file of Array.from(files)) {
        if (next.length >= max) {
          setProblem(`Du kannst höchstens ${max} Fotos anhängen.`);
          break;
        }
        try {
          const prepared = await prepareImageForUpload(file, {
            maxBytes: 15 * 1024 * 1024,
            maxDimension: 1600,
            quality: 0.8,
            minDimension: 50,
          });
          const url = await toDataUrl(prepared);
          if (url.length > INQUIRY_LIMITS.photoDataUrlChars) throw new Error("Das Foto ist zu groß.");
          next.push(url);
        } catch (e) {
          setProblem(e instanceof ImageValidationError || e instanceof Error ? e.message : "Das Foto konnte nicht verarbeitet werden.");
        }
      }
      onChange(next);
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {photos.map((url, i) => (
          <div key={i} className="relative h-20 w-20 overflow-hidden rounded-md border border-border">
            <img src={url} alt={`Foto ${i + 1}`} className="h-full w-full object-cover" />
            <button
              type="button"
              aria-label={`Foto ${i + 1} entfernen`}
              disabled={disabled}
              onClick={() => onChange(photos.filter((_, j) => j !== i))}
              className="absolute right-0.5 top-0.5 rounded-full bg-background/90 p-0.5 text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        multiple
        className="hidden"
        onChange={(e) => void onFiles(e.target.files)}
        disabled={disabled || busy}
      />
      {photos.length < max && (
        <Button type="button" variant="outline" size="sm" disabled={disabled || busy} onClick={() => inputRef.current?.click()}>
          <ImagePlus className="mr-2 h-4 w-4" />
          {busy ? "Foto wird verarbeitet …" : "Foto hinzufügen"}
        </Button>
      )}
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}
