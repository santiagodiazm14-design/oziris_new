"use client";

import React, { useState } from "react";

interface ImageWithFallbackProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, "src" | "onError"> {
  src?: string | null;
  /** Lo que se muestra si no hay imagen o el archivo ya no existe. */
  fallback?: React.ReactNode;
}

/**
 * Imagen que, si el archivo no carga (se borro o la URL quedo vieja), muestra
 * un marcador en vez del icono de imagen rota del navegador.
 */
export default function ImageWithFallback({ src, fallback, className, alt = "", ...rest }: ImageWithFallbackProps) {
  // Se recuerda cual URL fallo: si cambia la imagen (se sube otra), se intenta de nuevo
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!src || failedSrc === src) {
    return <>{fallback ?? <div className={`${className ?? ""} bg-gradient-to-br from-[#122421] to-[#0c181f]`} aria-hidden="true" />}</>;
  }
  // eslint-disable-next-line @next/next/no-img-element -- las imagenes vienen del backend (otro origen) y pueden ser dinamicas
  return <img src={src} alt={alt} className={className} onError={() => setFailedSrc(src)} {...rest} />;
}
