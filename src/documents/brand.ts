import logoUrl from '@/assets/logo-la-aldea.jpg?inline'
import { BRAND_LOGO_ID } from '@/domain/factories'
import type { Logo } from '@/domain/types'

/** Logotipo de M La Aldea: viene puesto de serie y se puede cambiar en Ajustes. */
export const brandLogo: Logo = { id: BRAND_LOGO_ID, dataUrl: logoUrl, width: 418, height: 258 }
