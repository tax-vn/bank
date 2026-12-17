import type { Company, MappingRule, Partner } from '../types';
import type { MappingRuleInput } from '../services/storage/interfaces';
import {
  collapseSpacedInitials,
  normalizeCompanyName,
  removeDiacritics,
  stripCompanyGeoSuffix,
} from './normalizeVN';
import { validateKeywordRulePattern } from './invoiceExtractor';

export interface AutoKeywordGenerationResult {
  /** Danh sách quy tắc mới sẵn sàng lưu vào ruleRepo.bulkUpsertRules */
  newRules: Omit<MappingRuleInput, 'companyId'>[];
  /** Số đối tượng đã sinh được ít nhất 1 từ khóa mới */
  partnersCoveredCount: number;
  /** Số từ khóa đã có sẵn trong kho quy tắc (giữ nguyên, không ghi đè) */
  skippedExistingCount: number;
  /** Số ứng viên bị loại do trùng giữa >= 2 đối tượng khác nhau */
  skippedAmbiguousCount: number;
}

const GENERIC_SINGLE_OR_TRADE_WORDS = new Set([
  'VIET',
  'NAM',
  'VIET NAM',
  'VIETNAM',
  'MINH',
  'PHAT',
  'THANH',
  'LONG',
  'HUNG',
  'THINH',
  'PHU',
  'QUOC',
  'HOANG',
  'NGUYEN',
  'TRAN',
  'PHAM',
  'THIEN',
  'PHUC',
  'BINH',
  'AN',
  'HOA',
  'DAI',
  'TAN',
  'DONG',
  'TAY',
  'BAC',
  'SAI GON',
  'HA NOI',
  'TPHCM',
  'HCM',
  'DA NANG',
  'BINH DUONG',
  'DONG NAI',
  'XAY DUNG',
  'THIET BI',
  'VAT TU',
  'NOI THAT',
  'GIAO NHAN',
  'VAN CHUYEN',
  'VAN TAI',
  'LOGISTICS',
  'TRADING',
  'SERVICE',
  'SERVICES',
  'GROUP',
  'GLOBAL',
  'INTERNATIONAL',
  'SOLUTIONS',
  'SOLUTION',
  'TECH',
  'TECHNOLOGY',
  'SYSTEM',
  'SYSTEMS',
  'CO KHI',
  'BAO BI',
  'THUC PHAM',
  'DUOC PHAM',
  'NONG SAN',
  'DIEN TU',
  'DIEN LANH',
  'CONG NGHE',
  'KY THUAT',
  'TU VAN',
  'DAU TU',
  'PHAT TRIEN',
  'QUOC TE',
  'TONG HOP',
  'HOANG GIA',
]);

const LEADING_ORG_DESCRIPTOR_RE =
  /^(?:CO\s+SO|CUA\s+HANG(?:\s+XANG\s+DAU)?|TRUNG\s+TAM|PHONG\s+KHAM|XUONG(?:\s+SAN\s+XUAT)?|NHA\s+MAY|DAI\s+LY|VAN\s+PHONG(?:\s+DAI\s+DIEN)?|CHI\s+CUC|TRAM\s+Y\s+TE)\s+/i;

const LEADING_INDUSTRY_DESCRIPTOR_RE =
  /^(?:KY\s+THUAT|THIET\s+BI(?:\s+VA\s+GIAI\s+PHAP)?|VAT\s+TU|NOI\s+THAT|GIAO\s+NHAN|VAN\s+CHUYEN|VAN\s+TAI|XAY\s+DUNG|CO\s+KHI|BAO\s+BI|IN\s+AN|THUC\s+PHAM|NONG\s+SAN|DUOC\s+PHAM|DIEN\s+TU|DIEN\s+LANH|CONG\s+NGHE|TU\s+VAN|DAU\s+TU|PHAT\s+TRIEN|SAN\s+XUAT|KINH\s+DOANH|PHAN\s+PHOI|CUNG\s+UNG)\s+/i;

const BRANCH_LOC_ONLY_RE =
  /\s+(?:TAI\s+(?:TP\s*HCM|TPHCM|HO\s+CHI\s+MINH|HA\s+NOI|DA\s+NANG|BINH\s+DUONG|DONG\s+NAI|HAI\s+PHONG|CAN\s+THO)|TP\s*HCM|TPHCM)$/i;

function isSafeAutoKeyword(
  candidate: string,
  companyShortName?: string,
  companyFullName?: string,
  allow3CharAlias = false
): boolean {
  const clean = candidate.replace(/\s+/g, ' ').trim().toUpperCase();
  if (!clean) return false;
  if (clean.length > 48) return false;

  const compact = clean.replace(/\s+/g, '');
  const minLen = allow3CharAlias ? 3 : 4;
  if (compact.length < minLen) return false;

  if (GENERIC_SINGLE_OR_TRADE_WORDS.has(clean)) return false;

  // Chặn từ đơn 1 từ quá ngắn hoặc quá phổ biến (trừ tên thương hiệu riêng >= 5 ký tự hoặc alias viết rõ)
  const words = clean.split(' ').filter(Boolean);
  if (words.length === 1 && !allow3CharAlias && compact.length < 4) return false;
  if (words.length === 1 && /^\d+$/.test(compact)) return false;

  const validation = validateKeywordRulePattern(clean, companyShortName, companyFullName);
  return validation.valid;
}

/**
 * Trích xuất các ứng viên từ khóa sạch (theo thứ tự ưu tiên từ gọn đến đầy đủ) cho 1 đối tượng KH/NCC.
 */
export function extractPartnerKeywordCandidates(
  partner: Pick<Partner, 'maDoiTuong' | 'tenDoiTuong'>,
  companyShortName?: string,
  companyFullName?: string
): { pattern: string; isAlias: boolean }[] {
  const rawName = (partner.tenDoiTuong || '').trim();
  if (!rawName) return [];

  const results: { pattern: string; isAlias: boolean }[] = [];
  const seen = new Set<string>();
  const add = (cand: string, isAlias = false) => {
    const clean = cand.replace(/\s+/g, ' ').trim().toUpperCase();
    if (!clean || seen.has(clean)) return;
    if (!isSafeAutoKeyword(clean, companyShortName, companyFullName, isAlias)) return;
    seen.add(clean);
    results.push({ pattern: clean, isAlias });
  };

  // 1. Tách tên viết tắt / tên giao dịch trong ngoặc đơn nếu có: VD "Công ty TNHH ABC (ABCCORP)"
  const parenMatches = rawName.matchAll(/\(([^()]{2,36})\)/g);
  for (const pm of parenMatches) {
    const insideRaw = removeDiacritics(pm[1] || '')
      .toUpperCase()
      .replace(/[^A-Z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!insideRaw) continue;
    const insideCollapsed = collapseSpacedInitials(insideRaw);
    const insideCore = normalizeCompanyName(insideCollapsed) || insideCollapsed;
    if (insideCore && !/^(?:VN|VIET\s+NAM|HCM|TPHCM|HA\s+NOI|CN|OLD|CU|MOI)$/.test(insideCore)) {
      add(insideCore, true);
    }
  }

  // Bỏ phần ngoặc đơn khi chuẩn hóa tên chính
  const nameWithoutParens = rawName.replace(/\([^()]*\)/g, ' ').trim();
  const coreName = normalizeCompanyName(nameWithoutParens);
  if (!coreName) return results;

  // 2. Bỏ hậu tố địa lý / quốc gia (VD: "YUSEN LOGISTICS VIET NAM TAI TPHCM" -> "YUSEN LOGISTICS")
  const brandNoGeo = stripCompanyGeoSuffix(coreName);
  if (brandNoGeo && brandNoGeo !== coreName) {
    add(brandNoGeo, false);
  }

  // 3. Bỏ riêng phần "TAI TPHCM / TAI HA NOI" nhưng giữ "VIET NAM" làm phương án phân biệt khi trùng brand
  const coreNoBranchLoc = coreName.replace(BRANCH_LOC_ONLY_RE, '').trim();
  if (coreNoBranchLoc && coreNoBranchLoc !== brandNoGeo) {
    add(coreNoBranchLoc, false);
  }

  // 4. Bỏ tiền tố loại hình đơn vị (Cơ sở / Cửa hàng / Trung tâm / Phòng khám...)
  const baseForStrip = brandNoGeo || coreNoBranchLoc || coreName;
  const withoutOrgDesc = baseForStrip.replace(LEADING_ORG_DESCRIPTOR_RE, '').trim();
  if (withoutOrgDesc && withoutOrgDesc !== baseForStrip) {
    add(withoutOrgDesc, false);
  }

  // 5. Nếu tên lõi vẫn dài (>= 4 từ) và bắt đầu bằng cụm ngành nghề chung (Kỹ thuật / Thiết bị / Vận tải...),
  //    tách thêm cụm thương hiệu phía sau (VD: "KY THUAT XE NANG TPP" -> "XE NANG TPP")
  const activeDescSource = withoutOrgDesc || baseForStrip;
  const activeWords = activeDescSource.split(' ').filter(Boolean);
  if (activeWords.length >= 4) {
    const withoutIndustry = activeDescSource.replace(LEADING_INDUSTRY_DESCRIPTOR_RE, '').trim();
    const tailWords = withoutIndustry.split(' ').filter(Boolean);
    if (
      withoutIndustry &&
      withoutIndustry !== activeDescSource &&
      tailWords.length >= 2 &&
      withoutIndustry.replace(/\s+/g, '').length >= 6
    ) {
      add(withoutIndustry, false);
    }
  }

  // 6. Tên lõi đầy đủ (dự phòng khi các phiên bản rút gọn bị trùng giữa 2 đối tượng)
  add(coreName, false);

  return results;
}

/**
 * Tự động sinh bộ quy tắc từ khóa (KEYWORD) an toàn cho danh sách đối tượng KH / NCC:
 * - Lọc 4 lớp: Hợp lệ · Duy nhất toàn danh mục · Tối giản không trùng thừa · Không ghi đè quy tắc đã có.
 * - Để trống TK Nợ/Có gợi ý để động cơ đối chiếu tự hạch toán đúng chiều Thu/Chi (an toàn tuyệt đối cho KH_NCC).
 */
export function buildAutoPartnerKeywordRules(params: {
  /** Toàn bộ danh mục đối tượng hiện có của công ty (dùng để kiểm tra duy nhất toàn cục) */
  allPartners: Partner[];
  /** Tập đối tượng mục tiêu muốn tạo từ khóa (mặc định: toàn bộ allPartners) */
  targetPartnerCodes?: string[];
  /** Danh sách quy tắc hiện đang có của công ty (để không ghi đè quy tắc thủ công/đã học) */
  existingRules: MappingRule[];
  company: Pick<Company, 'tenVietTat' | 'tenCongTy'>;
}): AutoKeywordGenerationResult {
  const { allPartners, targetPartnerCodes, existingRules, company } = params;
  if (allPartners.length === 0) {
    return {
      newRules: [],
      partnersCoveredCount: 0,
      skippedExistingCount: 0,
      skippedAmbiguousCount: 0,
    };
  }

  const targetSet =
    targetPartnerCodes && targetPartnerCodes.length > 0
      ? new Set(targetPartnerCodes.map((c) => c.trim().toUpperCase()).filter(Boolean))
      : null;

  const existingPatternSet = new Set(
    existingRules.map((r) => r.pattern.trim().toUpperCase()).filter(Boolean)
  );

  // Chuẩn bị tên lõi của toàn bộ đối tượng để kiểm tra chéo (cross-partner collision)
  const partnerCores = allPartners.map((p) => ({
    code: p.maDoiTuong.trim().toUpperCase(),
    core: normalizeCompanyName(p.tenDoiTuong),
  }));

  // Bước 1: Sinh toàn bộ ứng viên trên toàn danh mục và đếm số đối tượng khác nhau sở hữu từng ứng viên
  const candidatesByPartnerCode = new Map<string, { pattern: string; isAlias: boolean }[]>();
  const ownersByPattern = new Map<string, Set<string>>();

  for (const p of allPartners) {
    const code = p.maDoiTuong.trim().toUpperCase();
    if (!code) continue;
    const cands = extractPartnerKeywordCandidates(p, company.tenVietTat, company.tenCongTy);
    candidatesByPartnerCode.set(code, cands);
    for (const c of cands) {
      let owners = ownersByPattern.get(c.pattern);
      if (!owners) {
        owners = new Set<string>();
        ownersByPattern.set(c.pattern, owners);
      }
      owners.add(code);
    }
  }

  // Kiểm tra xem pattern có nằm trọn trong tên lõi của một đối tượng KHÁC hay không
  // (tránh việc từ khóa ngắn của đối tượng A ăn nhầm vào tên đầy đủ của đối tượng B)
  const isContainedInAnotherPartnerCore = (pattern: string, ownerCode: string): boolean => {
    const paddedPat = ` ${pattern} `;
    for (const other of partnerCores) {
      if (other.code === ownerCode || !other.core) continue;
      if (` ${other.core} `.includes(paddedPat)) {
        return true;
      }
    }
    return false;
  };

  const newRules: Omit<MappingRuleInput, 'companyId'>[] = [];
  const addedPatterns = new Set<string>();
  let partnersCoveredCount = 0;
  let skippedExistingCount = 0;
  let skippedAmbiguousCount = 0;

  for (const p of allPartners) {
    const code = p.maDoiTuong.trim().toUpperCase();
    if (!code) continue;
    if (targetSet && !targetSet.has(code)) continue;

    const cands = candidatesByPartnerCode.get(code) || [];
    if (cands.length === 0) continue;

    // Lọc các ứng viên duy nhất toàn danh mục
    const uniqueCands: { pattern: string; isAlias: boolean }[] = [];
    for (const c of cands) {
      const owners = ownersByPattern.get(c.pattern);
      if (!owners || owners.size > 1) {
        skippedAmbiguousCount++;
        continue;
      }
      // Nếu là từ đơn ngắn (1 từ) hoặc chứa trong tên đối tượng khác mà còn ứng viên dài hơn -> tránh đè
      const isSingleWord = !c.pattern.includes(' ');
      if (isSingleWord && isContainedInAnotherPartnerCore(c.pattern, code)) {
        skippedAmbiguousCount++;
        continue;
      }
      uniqueCands.push(c);
    }

    if (uniqueCands.length === 0) continue;

    // Chọn tối ưu: ưu tiên 1 từ khóa chính gọn nhất không chứa trong tên đối tượng khác + tối đa 1 alias trong ngoặc (nếu khác)
    const aliases = uniqueCands.filter((c) => c.isAlias);
    const primaries = uniqueCands
      .filter((c) => !c.isAlias)
      .sort((a, b) => {
        const aInOther = isContainedInAnotherPartnerCore(a.pattern, code) ? 1 : 0;
        const bInOther = isContainedInAnotherPartnerCore(b.pattern, code) ? 1 : 0;
        if (aInOther !== bInOther) return aInOther - bInOther;
        // Ưu tiên cụm 2-4 từ gọn vừa đủ (dễ khớp sao kê thực tế hơn tên hành chính quá dài)
        return a.pattern.length - b.pattern.length;
      });

    const chosen: string[] = [];
    if (primaries.length > 0) {
      chosen.push(primaries[0].pattern);
    }
    for (const al of aliases) {
      const alreadyCovered = chosen.some(
        (ex) => ` ${al.pattern} `.includes(` ${ex} `) || ` ${ex} `.includes(` ${al.pattern} `)
      );
      if (!alreadyCovered && chosen.length < 2) {
        chosen.push(al.pattern);
      }
    }

    let partnerAdded = false;
    for (const pat of chosen) {
      if (existingPatternSet.has(pat)) {
        skippedExistingCount++;
        continue;
      }
      if (addedPatterns.has(pat)) continue;
      addedPatterns.add(pat);
      newRules.push({
        pattern: pat,
        matchType: 'KEYWORD',
        maDoiTuong: p.maDoiTuong.trim(),
        tkNoGoiY: '',
        tkCoGoiY: '',
      });
      partnerAdded = true;
    }

    if (partnerAdded) {
      partnersCoveredCount++;
    }
  }

  return {
    newRules,
    partnersCoveredCount,
    skippedExistingCount,
    skippedAmbiguousCount,
  };
}
