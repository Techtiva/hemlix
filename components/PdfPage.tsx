"use client";

import { Box } from "@mui/material";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { memo, useEffect, useRef, useState, type ReactNode } from "react";

type Props = {
  pdf: PDFDocumentProxy;
  pageIndex: number;
  width: number; // i PDF-punkter
  height: number;
  scale: number;
  children?: ReactNode; // overlay, positionerat i CSS-pixlar (punkter * scale)
};

/** Renderar en PDF-sida till canvas när den syns i viewporten. */
function PdfPage({ pdf, pageIndex, width, height, scale, children }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => entry.isIntersecting && setVisible(true), { rootMargin: "800px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let task: RenderTask | null = null;
    let cancelled = false;
    void (async () => {
      const page = await pdf.getPage(pageIndex + 1);
      if (cancelled || !canvasRef.current) return;
      const dpr = window.devicePixelRatio || 1;
      const viewport = page.getViewport({ scale: scale * dpr });
      const canvas = canvasRef.current;
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      task = page.render({ canvas, viewport });
      try {
        await task.promise;
      } catch {
        /* avbruten rendering */
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [pdf, pageIndex, scale, visible]);

  return (
    <Box
      ref={wrapRef}
      sx={{
        position: "relative",
        width: width * scale,
        height: height * scale,
        bgcolor: "white",
        boxShadow: 2,
        mx: "auto",
        userSelect: "none",
      }}
    >
      <canvas ref={canvasRef} style={{ width: "100%", height: "100%", display: "block" }} />
      <Box sx={{ position: "absolute", inset: 0 }}>{children}</Box>
    </Box>
  );
}

export default memo(PdfPage);
