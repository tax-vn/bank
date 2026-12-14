export type FontFamilyId =
  | 'plus-jakarta'
  | 'be-vietnam'
  | 'manrope'
  | 'ibm-plex'
  | 'dm-sans'
  | 'system-ui'
  | 'segoe-calibri'
  | 'arial'
  | 'tahoma'
  | 'times-new-roman';

export type FontSizeScale = 'compact' | 'standard' | 'medium' | 'large';

export interface BackgroundPreset {
  id: string;
  label: string;
  hex: string;
  description: string;
}

export interface FontOption {
  id: FontFamilyId;
  label: string;
  cssValue: string;
  sample: string;
}

export interface FontSizeOption {
  id: FontSizeScale;
  label: string;
  px: number;
  note: string;
}

export interface AppearanceSettings {
  backgroundColor: string;
  fontFamily: FontFamilyId;
  fontSize: FontSizeScale;
  brandName: string;
  brandSubtitle: string;
  customLogoDataUrl: string | null; // Header logo (square or horizontal)
  customIconDataUrl: string | null; // Favicon & square brand icon
  logoStyle: 'ICON_AND_TEXT' | 'LOGO_ONLY';
}

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  {
    id: 'slate',
    label: 'Xám sáng chuẩn',
    hex: '#f8fafc',
    description: 'Mặc định cân bằng độ tương phản bảng số liệu',
  },
  {
    id: 'pure-white',
    label: 'Trắng tinh khiết',
    hex: '#ffffff',
    description: 'Tối giản sắc nét cho màn hình độ sáng thấp',
  },
  {
    id: 'warm-paper',
    label: 'Kem dịu mắt',
    hex: '#faf7f2',
    description: 'Giảm ánh sáng xanh khi đối chiếu sổ sách lâu',
  },
  {
    id: 'cool-mist',
    label: 'Xanh sương nhẹ',
    hex: '#eef4fa',
    description: 'Tông xanh kế toán nhẹ nhàng, dễ phân tách vùng',
  },
  {
    id: 'soft-sage',
    label: 'Xanh ngọc dịu',
    hex: '#f0f7f4',
    description: 'Mát mắt, dễ chịu khi làm việc nhiều giờ liên tục',
  },
  {
    id: 'soft-gray',
    label: 'Ghi trung tính',
    hex: '#f1f5f9',
    description: 'Làm nổi bật rõ các khung thẻ và bảng dữ liệu trắng',
  },
];

export const FONT_OPTIONS: FontOption[] = [
  {
    id: 'plus-jakarta',
    label: 'Plus Jakarta Sans',
    cssValue: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif',
    sample: 'Chứng từ kế toán · 125.450.000 đ',
  },
  {
    id: 'be-vietnam',
    label: 'Be Vietnam Pro',
    cssValue: '"Be Vietnam Pro", -apple-system, BlinkMacSystemFont, sans-serif',
    sample: 'Tối ưu dấu tiếng Việt · 125.450.000 đ',
  },
  {
    id: 'manrope',
    label: 'Manrope',
    cssValue: '"Manrope", -apple-system, BlinkMacSystemFont, sans-serif',
    sample: 'Hiện đại, gọn gàng · 125.450.000 đ',
  },
  {
    id: 'ibm-plex',
    label: 'IBM Plex Sans',
    cssValue: '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, sans-serif',
    sample: 'Chuẩn doanh nghiệp tài chính · 125.450.000 đ',
  },
  {
    id: 'dm-sans',
    label: 'DM Sans',
    cssValue: '"DM Sans", -apple-system, BlinkMacSystemFont, sans-serif',
    sample: 'Tròn nét, thoáng mắt · 125.450.000 đ',
  },
  {
    id: 'system-ui',
    label: 'Font Hệ thống máy tính (System UI)',
    cssValue: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    sample: 'Mặc định Windows / macOS · 125.450.000 đ',
  },
  {
    id: 'segoe-calibri',
    label: 'Segoe UI / Calibri',
    cssValue: '"Segoe UI", Calibri, system-ui, sans-serif',
    sample: 'Quen thuộc như Excel & MISA · 125.450.000 đ',
  },
  {
    id: 'arial',
    label: 'Arial (Hệ thống)',
    cssValue: 'Arial, Helvetica, sans-serif',
    sample: 'Phổ biến văn phòng · 125.450.000 đ',
  },
  {
    id: 'tahoma',
    label: 'Tahoma (Hệ thống)',
    cssValue: 'Tahoma, Geneva, Verdana, sans-serif',
    sample: 'Rõ dấu tiếng Việt cỡ nhỏ · 125.450.000 đ',
  },
  {
    id: 'times-new-roman',
    label: 'Times New Roman (Hệ thống)',
    cssValue: '"Times New Roman", Times, Georgia, serif',
    sample: 'Chuẩn sổ sách & văn bản VN · 125.450.000 đ',
  },
];

export const FONT_SIZE_OPTIONS: FontSizeOption[] = [
  { id: 'compact', label: 'Nhỏ gọn (14px)', px: 14, note: 'Hiển thị nhiều cột hơn trên màn hình nhỏ' },
  { id: 'standard', label: 'Tiêu chuẩn (16px)', px: 16, note: 'Tỷ lệ cân đối mặc định cho đa số màn hình' },
  { id: 'medium', label: 'Lớn vừa (17px)', px: 17, note: 'Dễ đọc rõ số liệu trên màn hình phân giải cao' },
  { id: 'large', label: 'Cỡ lớn (18px)', px: 18, note: 'Giảm mỏi mắt khi làm việc ban đêm' },
];

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  backgroundColor: '#f8fafc',
  fontFamily: 'plus-jakarta',
  fontSize: 'standard',
  brandName: 'Sổ Ngân Hàng Pro',
  brandSubtitle: 'Đối chiếu sao kê & MISA AMIS',
  customLogoDataUrl: null,
  customIconDataUrl: null,
  logoStyle: 'ICON_AND_TEXT',
};

const STORAGE_KEY = 'snh_appearance_settings_v1';

export function loadAppearanceSettings(): AppearanceSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APPEARANCE };
    const parsed = JSON.parse(raw) as Partial<AppearanceSettings>;
    return {
      ...DEFAULT_APPEARANCE,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

export function saveAppearanceSettings(settings: AppearanceSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch (err) {
    console.error('Không thể lưu cấu hình giao diện vào localStorage:', err);
  }
}

export function applyAppearanceToDocument(
  settings: AppearanceSettings,
  fallbackIconHref: string
): void {
  const root = document.documentElement;
  root.style.setProperty('--app-bg', settings.backgroundColor || DEFAULT_APPEARANCE.backgroundColor);

  const fontOpt = FONT_OPTIONS.find((f) => f.id === settings.fontFamily) ?? FONT_OPTIONS[0];
  root.style.setProperty('--app-font', fontOpt.cssValue);

  const sizeOpt = FONT_SIZE_OPTIONS.find((s) => s.id === settings.fontSize) ?? FONT_SIZE_OPTIONS[1];
  root.style.fontSize = `${sizeOpt.px}px`;

  // Sync browser tab title
  const cleanName = settings.brandName.trim() || DEFAULT_APPEARANCE.brandName;
  document.title = `${cleanName} — Đối Chiếu Sao Kê & MISA AMIS`;

  // Sync browser tab favicon
  const iconHref = settings.customIconDataUrl || settings.customLogoDataUrl || fallbackIconHref;
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  link.href = iconHref;
}

/**
 * Nén ảnh tải lên thành Data URL PNG gọn nhẹ để lưu bền vững trong localStorage
 */
export function processUploadedImageToDataUrl(
  file: File,
  maxWidth: number,
  maxHeight: number
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Vui lòng chọn file hình ảnh hợp lệ (PNG, JPG, SVG, WebP).'));
      return;
    }

    // Keep SVG directly if small enough (< 150KB)
    if (file.type === 'image/svg+xml' && file.size <= 150 * 1024) {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Không thể đọc file ảnh SVG.'));
      reader.readAsDataURL(file);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width, maxHeight / img.height);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Trình duyệt không hỗ trợ xử lý ảnh Canvas.'));
          return;
        }
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('File hình ảnh bị lỗi hoặc không đọc được.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Không thể đọc file hình ảnh từ máy tính.'));
    reader.readAsDataURL(file);
  });
}
