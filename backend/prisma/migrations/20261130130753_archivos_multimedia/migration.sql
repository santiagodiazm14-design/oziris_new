-- CreateTable
CREATE TABLE "archivos_multimedia" (
    "id" TEXT NOT NULL,
    "tipo_mime" TEXT NOT NULL,
    "tamano" INTEGER NOT NULL,
    "contenido" BYTEA NOT NULL,
    "usuario_id" TEXT,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "archivos_multimedia_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "archivos_multimedia_usuario_id_idx" ON "archivos_multimedia"("usuario_id");

-- AddForeignKey
ALTER TABLE "archivos_multimedia" ADD CONSTRAINT "archivos_multimedia_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;
