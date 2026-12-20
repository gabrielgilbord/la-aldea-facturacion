/** Qué archivos se aceptan al importar. Aparte de `extract.ts` para no cargar el OCR al abrir la pantalla. */
const ACCEPTED = /\.(jpe?g|png|heic|heif|pdf)$/i
export const ACCEPT_ATTRIBUTE = '.jpg,.jpeg,.png,.heic,.heif,.pdf,image/jpeg,image/png,image/heic,image/heif,application/pdf'

export const isAccepted = (file: File) =>
  ACCEPTED.test(file.name) || /^(image\/(jpeg|png|heic|heif)|application\/pdf)$/.test(file.type)
