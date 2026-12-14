import { useRef, useState } from 'react';
import { Check, Image as ImageIcon, Palette, RotateCcw, Trash2, Type, Upload, X } from 'lucide-react';
import {
  BACKGROUND_PRESETS,
  DEFAULT_APPEARANCE,
  FONT_OPTIONS,
  FONT_SIZE_OPTIONS,
  processUploadedImageToDataUrl,
  type AppearanceSettings,
} from '../services/appearanceService';
import defaultBrandIcon from '../assets/images/brand_icon_accounting_1797246505817.jpg';

interface AppearanceModalProps {
  isOpen: boolean;
  settings: AppearanceSettings;
  onChange: (next: AppearanceSettings) => void;
  onClose: () => void;
}

export function AppearanceModal({
  isOpen,
  settings,
  onChange,
  onClose,
}: AppearanceModalProps) {
  const [tab, setTab] = useState<'THEME' | 'BRAND'>('THEME');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const logoInputRef = useRef<HTMLInputElement>(null);
  const iconInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const update = (patch: Partial<AppearanceSettings>) => {
    setError('');
    onChange({ ...settings, ...patch });
  };

  const handleUploadImage = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'LOGO' | 'ICON'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setNotice('');
    try {
      const dataUrl =
        kind === 'LOGO'
          ? await processUploadedImageToDataUrl(file, 420, 120)
          : await processUploadedImageToDataUrl(file, 192, 192);

      if (kind === 'LOGO') {
        update({ customLogoDataUrl: dataUrl });
        setNotice('Đã cập nhật hình ảnh Logo thương hiệu trên thanh tiêu đề.');
      } else {
        update({ customIconDataUrl: dataUrl });
        setNotice('Đã cập nhật Icon thương hiệu & Favicon trên tab trình duyệt.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xử lý hình ảnh tải lên.');
    } finally {
      e.target.value = '';
    }
  };

  const handleResetAll = () => {
    setError('');
    onChange({ ...DEFAULT_APPEARANCE });
    setNotice('Đã khôi phục toàn bộ giao diện, phông chữ và thương hiệu về mặc định.');
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <Palette className="w-5 h-5 text-blue-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Tùy chỉnh Giao diện &amp; Thương hiệu Riêng
              </h2>
              <p className="text-xs text-slate-500">
                Thay đổi màu nền, phông chữ, cỡ chữ, logo công ty và icon tab trình duyệt (lưu cục bộ trên máy).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 pt-3 border-b border-slate-200 flex items-center gap-2 bg-slate-50/70">
          <button
            type="button"
            onClick={() => {
              setTab('THEME');
              setError('');
              setNotice('');
            }}
            className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-t-lg border-b-2 transition-colors ${
              tab === 'THEME'
                ? 'border-blue-700 text-blue-800 bg-white'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Type className="w-3.5 h-3.5" />
            Màu nền, Font chữ &amp; Cỡ chữ
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('BRAND');
              setError('');
              setNotice('');
            }}
            className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-t-lg border-b-2 transition-colors ${
              tab === 'BRAND'
                ? 'border-blue-700 text-blue-800 bg-white'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            Logo &amp; Icon thương hiệu riêng
          </button>
        </div>

        <div className="p-6 space-y-6 overflow-y-auto flex-1">
          {error && (
            <div className="px-3.5 py-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {error}
            </div>
          )}
          {notice && (
            <div className="px-3.5 py-2.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
              {notice}
            </div>
          )}

          {tab === 'THEME' ? (
            <>
              {/* Background Color Presets */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">1. Màu nền giao diện</h3>
                    <p className="text-xs text-slate-500">
                      Chọn tông nền dịu mắt khi làm việc với bảng số liệu lớn hoặc tự chọn mã màu.
                    </p>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer shrink-0">
                    <span>Màu tùy chọn:</span>
                    <input
                      type="color"
                      value={settings.backgroundColor}
                      onChange={(e) => update({ backgroundColor: e.target.value })}
                      className="w-8 h-8 rounded border border-slate-300 cursor-pointer bg-white p-0.5"
                    />
                    <span className="font-mono text-[11px] text-slate-500 uppercase">
                      {settings.backgroundColor}
                    </span>
                  </label>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {BACKGROUND_PRESETS.map((preset) => {
                    const selected =
                      settings.backgroundColor.toLowerCase() === preset.hex.toLowerCase();
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => update({ backgroundColor: preset.hex })}
                        className={`text-left p-3 rounded-lg border transition-colors ${
                          selected
                            ? 'border-blue-700 ring-1 ring-blue-700 bg-blue-50/30'
                            : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-5 h-5 rounded border border-slate-300 shrink-0"
                              style={{ backgroundColor: preset.hex }}
                            />
                            <span className="text-xs font-semibold text-slate-900">
                              {preset.label}
                            </span>
                          </div>
                          {selected && <Check className="w-3.5 h-3.5 text-blue-700 shrink-0" />}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1.5 leading-snug">
                          {preset.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <hr className="border-slate-200" />

              {/* Font Family Selector */}
              <div className="space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">2. Phông chữ hiển thị</h3>
                  <p className="text-xs text-slate-500">
                    Các phông chữ hỗ trợ đầy đủ dấu tiếng Việt; số tiền &amp; MST luôn giữ kiểu chữ thẳng cột (tabular-nums).
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {FONT_OPTIONS.map((font) => {
                    const selected = settings.fontFamily === font.id;
                    return (
                      <button
                        key={font.id}
                        type="button"
                        onClick={() => update({ fontFamily: font.id })}
                        className={`text-left p-3 rounded-lg border transition-colors ${
                          selected
                            ? 'border-blue-700 ring-1 ring-blue-700 bg-blue-50/30'
                            : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className="text-xs font-semibold text-slate-900"
                            style={{ fontFamily: font.cssValue }}
                          >
                            {font.label}
                          </span>
                          {selected && <Check className="w-3.5 h-3.5 text-blue-700" />}
                        </div>
                        <div
                          className="text-xs text-slate-500 mt-1"
                          style={{ fontFamily: font.cssValue }}
                        >
                          {font.sample}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <hr className="border-slate-200" />

              {/* Font Size Selector */}
              <div className="space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">3. Cỡ chữ giao diện</h3>
                  <p className="text-xs text-slate-500">
                    Tăng giảm đồng bộ kích thước chữ và bảng đối chiếu sao kê theo độ phân giải màn hình.
                  </p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {FONT_SIZE_OPTIONS.map((opt) => {
                    const selected = settings.fontSize === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => update({ fontSize: opt.id })}
                        className={`text-left p-3 rounded-lg border transition-colors ${
                          selected
                            ? 'border-blue-700 ring-1 ring-blue-700 bg-blue-50/40'
                            : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                      >
                        <div className="text-xs font-semibold text-slate-900">{opt.label}</div>
                        <div className="text-[11px] text-slate-500 mt-1 leading-snug">
                          {opt.note}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-6">
              {/* Live Header Preview */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">
                  Xem trước hiển thị trên Thanh tiêu đề (Top Header):
                </div>
                <div className="p-3.5 rounded-lg border border-slate-200 bg-white flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    {settings.logoStyle === 'LOGO_ONLY' && settings.customLogoDataUrl ? (
                      <img
                        src={settings.customLogoDataUrl}
                        alt={settings.brandName}
                        className="h-8 max-w-[180px] object-contain"
                      />
                    ) : (
                      <>
                        <img
                          src={
                            settings.customLogoDataUrl ||
                            settings.customIconDataUrl ||
                            defaultBrandIcon
                          }
                          alt={settings.brandName}
                          className="w-8 h-8 rounded-md object-cover border border-slate-200"
                        />
                        <span className="text-sm font-bold text-slate-900">
                          {settings.brandName || DEFAULT_APPEARANCE.brandName}
                        </span>
                      </>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-400">Thanh công cụ kế toán</span>
                </div>
              </div>

              {/* Brand Name & Style */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">
                    Tên thương hiệu / Đại lý thuế
                  </label>
                  <input
                    type="text"
                    value={settings.brandName}
                    onChange={(e) => update({ brandName: e.target.value })}
                    placeholder="VD: Kế Toán Việt Tín"
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">
                    Kiểu hiển thị trên thanh tiêu đề
                  </label>
                  <select
                    value={settings.logoStyle}
                    onChange={(e) =>
                      update({
                        logoStyle: e.target.value as AppearanceSettings['logoStyle'],
                      })
                    }
                    className="w-full h-9 px-2.5 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="ICON_AND_TEXT">Hiển thị Logo/Icon kèm Tên thương hiệu</option>
                    <option value="LOGO_ONLY">Chỉ hiển thị hình ảnh Logo ngang</option>
                  </select>
                </div>
              </div>

              {/* Custom Logo Upload */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 border border-slate-200 rounded-lg space-y-3 bg-slate-50/40">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900">
                      Hình ảnh Logo thanh tiêu đề
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Khuyên dùng PNG nền trong suốt hoặc SVG (tỷ lệ vuông hoặc ngang).
                    </p>
                  </div>
                  <div className="h-16 rounded-md border border-slate-200 bg-white flex items-center justify-center p-2">
                    <img
                      src={settings.customLogoDataUrl || defaultBrandIcon}
                      alt="Logo xem trước"
                      className="max-h-12 max-w-full object-contain rounded"
                    />
                  </div>
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleUploadImage(e, 'LOGO')}
                    className="hidden"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => logoInputRef.current?.click()}
                      className="flex-1 flex items-center justify-center gap-1.5 h-8 px-3 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Tải ảnh Logo
                    </button>
                    {settings.customLogoDataUrl && (
                      <button
                        type="button"
                        onClick={() => update({ customLogoDataUrl: null })}
                        className="h-8 px-2.5 text-xs text-slate-600 border border-slate-200 bg-white hover:text-red-600 rounded-md"
                        title="Xóa logo tùy chỉnh"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Custom Icon / Favicon Upload */}
                <div className="p-4 border border-slate-200 rounded-lg space-y-3 bg-slate-50/40">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900">
                      Icon thương hiệu (Favicon tab)
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Ảnh vuông 1:1 hiển thị trên tab trình duyệt và biểu tượng góc trái.
                    </p>
                  </div>
                  <div className="h-16 rounded-md border border-slate-200 bg-white flex items-center justify-center p-2">
                    <img
                      src={settings.customIconDataUrl || defaultBrandIcon}
                      alt="Icon thương hiệu xem trước"
                      className="w-11 h-11 object-cover rounded-lg border border-slate-200"
                    />
                  </div>
                  <input
                    ref={iconInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleUploadImage(e, 'ICON')}
                    className="hidden"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => iconInputRef.current?.click()}
                      className="flex-1 flex items-center justify-center gap-1.5 h-8 px-3 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Tải Icon riêng
                    </button>
                    {settings.customIconDataUrl && (
                      <button
                        type="button"
                        onClick={() => update({ customIconDataUrl: null })}
                        className="h-8 px-2.5 text-xs text-slate-600 border border-slate-200 bg-white hover:text-red-600 rounded-md"
                        title="Xóa icon tùy chỉnh"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleResetAll}
            className="flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-md hover:bg-slate-200/60"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Khôi phục mặc định
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
          >
            Xong
          </button>
        </div>
      </div>
    </div>
  );
}
