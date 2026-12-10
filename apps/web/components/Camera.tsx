"use client";
import { useEffect, useRef, useState } from "react";
import { Modal } from "./ui";

/**
 * Live camera capture with getUserMedia: preview, flip between cameras, snap, retake, attach.
 * Falls back to the OS camera picker (`capture`) when the browser can't open a stream.
 */
export function CameraModal({ onClose, onCapture }: { onClose: () => void; onCapture: (file: File) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const fallback = useRef<HTMLInputElement>(null);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [shot, setShot] = useState<{ url: string; blob: Blob } | null>(null);
  const [err, setErr] = useState("");
  const [cams, setCams] = useState(0);

  useEffect(() => {
    if (shot) return;
    let s: MediaStream | null = null;
    let alive = true;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser can't open the camera here.");
        s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1920 } }, audio: false });
        if (!alive) return s.getTracks().forEach((t) => t.stop());
        setStream(s);
        if (video.current) video.current.srcObject = s;
        const devices = await navigator.mediaDevices.enumerateDevices();
        setCams(devices.filter((d) => d.kind === "videoinput").length);
      } catch (e) {
        setErr((e as Error).name === "NotAllowedError" ? "Camera permission was denied." : (e as Error).message || "No camera found.");
      }
    })();
    return () => {
      alive = false;
      s?.getTracks().forEach((t) => t.stop());
    };
  }, [facing, shot]);

  function snap() {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext("2d")!.drawImage(v, 0, 0);
    c.toBlob((b) => b && setShot({ blob: b, url: URL.createObjectURL(b) }), "image/jpeg", 0.88);
    stream?.getTracks().forEach((t) => t.stop());
  }

  const stamp = () => new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-");

  return (
    <Modal
      title="Camera"
      onClose={onClose}
      footer={
        shot ? (
          <>
            <button className="btn btn--ghost" onClick={() => setShot(null)}>
              Retake
            </button>
            <button
              className="btn btn--ink"
              onClick={() => {
                onCapture(new File([shot.blob], `photo-${stamp()}.jpg`, { type: "image/jpeg" }));
                onClose();
              }}
            >
              Attach photo
            </button>
          </>
        ) : (
          <>
            {cams > 1 && (
              <button className="btn btn--ghost" onClick={() => setFacing((f) => (f === "user" ? "environment" : "user"))}>
                Flip camera
              </button>
            )}
            <button className="btn btn--signal" onClick={snap} disabled={!stream}>
              ● Capture
            </button>
          </>
        )
      }
    >
      <div className="camera">
        {shot ? <img src={shot.url} alt="Captured photo" /> : <video ref={video} autoPlay playsInline muted />}
      </div>
      {err && (
        <div className="slip" data-tag="NO CAMERA STREAM">
          <span>{err}</span>
          <button className="btn btn--sm" onClick={() => fallback.current?.click()}>
            Use the device camera picker instead
          </button>
          <input
            ref={fallback}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                onCapture(f);
                onClose();
              }
            }}
          />
        </div>
      )}
    </Modal>
  );
}
