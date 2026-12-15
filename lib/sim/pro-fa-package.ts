// FA 계약 총액 = 연봉 × 계약기간 + 계약금 + 옵션(최대)
// 계약금은 서명할 때 바로 받고, 옵션은 계약 기간의 각 시즌이 끝날 때 조건을 채운 만큼 받는다.
import { hash } from "./engine";
import type { ContractOffer, FaPackage, ProSeasonAssessment, ProfessionalPlayer, SalaryContract } from "./pro-types";
import type { Player } from "./types";

const UNIT = 10_000_000; // 1천만 원 단위로 끊는다
const floorUnit = (value: number) => Math.floor(value / UNIT + 1e-9) * UNIT;
const bonusRates = [0, 0, 0.15, 0.2, 0.25, 0.3, 0.32];
// 옵션 기준: 1군 등록 60% 이상이면 절반, 시즌 평가 B 이상이면 나머지 절반
export const OPTION_REGISTRATION_RATIO = 0.6;
const optionGrades = new Set(["S", "A", "B"]);

export function faPackageFor(seed: string | number, p: Player, offer: ContractOffer): FaPackage | undefined {
  if (offer.kind !== "fa" || !offer.faTerms || offer.lastChance || offer.registration === "developmental") return undefined;
  const total = offer.salary * offer.years, plan = offer.faTerms.plan, age = p.age ?? 19;
  const roll = (key: string) => (hash(`${seed}:fa-package:${key}:${offer.year}:${p.id}:${offer.club}`) % 9 - 4) / 100;
  const bonusRate = bonusRates[Math.min(6, offer.years)] + (plan === "money" ? 0.1 : plan === "security" ? 0.05 : plan === "contender" ? -0.05 : 0) + (offer.years > 1 ? roll("bonus") : 0);
  const optionRate = 0.15 + (age >= 33 ? 0.1 : age >= 30 ? 0.05 : 0) + (plan === "contender" ? 0.05 : plan === "money" ? -0.05 : 0) + roll("option");
  const signingBonus = floorUnit(total * Math.max(0, bonusRate));
  const optionPerSeason = floorUnit(total * Math.max(0, optionRate) / offer.years);
  if (!signingBonus && !optionPerSeason) return undefined;
  return { signingBonus, optionPerSeason };
}

export function scaleFaPackage(pack: FaPackage | undefined, multiplier: number): FaPackage | undefined {
  if (!pack) return undefined;
  return { signingBonus: floorUnit(pack.signingBonus * multiplier), optionPerSeason: floorUnit(pack.optionPerSeason * multiplier) };
}

export function faPackageTotals(salary: number, years: number, pack?: FaPackage) {
  const salaries = salary * years, bonus = pack?.signingBonus ?? 0, options = (pack?.optionPerSeason ?? 0) * years;
  return { salaries, bonus, options, guaranteed: salaries + bonus, total: salaries + bonus + options };
}

export function moneyText(value: number) {
  const eok = Math.floor(value / 100_000_000), man = Math.floor(value % 100_000_000 / 10_000);
  return eok ? `${eok.toLocaleString()}억${man ? ` ${man.toLocaleString()}만` : ""} 원` : `${man.toLocaleString()}만 원`;
}

export function faPackageSummary(salary: number, years: number, pack: FaPackage) {
  const t = faPackageTotals(salary, years, pack);
  return `총액 ${moneyText(t.total)}(계약금 ${moneyText(t.bonus)}, 옵션 최대 ${moneyText(t.options)}). 계약금은 지금 지급됩니다`;
}

function registrationRatio(row: ProSeasonAssessment) {
  const reg = row.honorRegistration;
  if (reg?.seasonDays) return Object.values(reg.firstDaysByClub).reduce((sum, days) => sum + days, 0) / reg.seasonDays;
  return row.firstTeam ? 1 : 0;
}

// 시즌 옵션 판정: 등록 일수와 시즌 평가 등급을 각각 절반씩 본다
export function seasonOptionResult(contract: SalaryContract, row: ProSeasonAssessment | undefined) {
  const per = contract.faPackage?.optionPerSeason ?? 0, half = floorUnit(per / 2);
  const registration = !!row && registrationRatio(row) >= OPTION_REGISTRATION_RATIO;
  const performance = !!row && !row.noAppearances && !!row.seasonRank && optionGrades.has(row.seasonRank.grade);
  return { registration, performance, amount: (registration ? half : 0) + (performance ? per - half : 0) };
}

export function paySigningBonus(pro: ProfessionalPlayer, contract: SalaryContract) {
  const amount = contract.faPackage?.signingBonus ?? 0;
  if (!amount || pro.bonuses?.some(row => row.contractId === contract.id && row.kind === "signing")) return;
  (pro.bonuses ??= []).push({ year: contract.startYear, club: contract.club, contractId: contract.id, kind: "signing", amount });
  pro.earnings += amount;
}

export function payOption(pro: ProfessionalPlayer, contract: SalaryContract, year: number) {
  if (!contract.faPackage?.optionPerSeason || contract.startYear > year || contract.endYear < year) return;
  if (pro.bonuses?.some(row => row.contractId === contract.id && row.kind === "option" && row.year === year)) return;
  const result = seasonOptionResult(contract, pro.assessments?.find(row => row.year === year));
  (pro.bonuses ??= []).push({ year, club: contract.club, contractId: contract.id, kind: "option", amount: result.amount, registration: result.registration, performance: result.performance });
  pro.earnings += result.amount;
}

export function validFaPackage(value: unknown): value is FaPackage {
  if (!value || typeof value !== "object") return false;
  const pack = value as FaPackage;
  return [pack.signingBonus, pack.optionPerSeason].every(n => Number.isSafeInteger(n) && n >= 0);
}
