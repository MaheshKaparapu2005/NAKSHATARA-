import type { BenchEmployee, BenchMatchResult, ClientRequirement } from '../shared/types.ts';

function normalizeSkill(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9+#.]+/g, ' ');
}

function skillsOverlap(empSkill: string, reqSkill: string): boolean {
  const a = normalizeSkill(empSkill);
  const b = normalizeSkill(reqSkill);
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

export function calculateBenchAgingDays(benchSince: string, referenceDate: Date = new Date()): number {
  const parsed = new Date(benchSince);
  if (Number.isNaN(parsed.getTime())) return 0;
  const diffMs = referenceDate.getTime() - parsed.getTime();
  return Math.max(0, Math.floor(diffMs / 86_400_000));
}

/**
 * Deterministically matches INTERNAL bench employees against a Client Requirement.
 * External recruitment candidates are intentionally excluded by type and repository boundary.
 *
 * Weights:
 * - Required Skills Match: 50%
 * - Preferred Skills Match: 10%
 * - Experience Fit: 15%
 * - Available Capacity / Bench Status: 15%
 * - Location & Work Mode Compatibility: 10%
 */
export function matchBenchEmployeesToRequirement(
  requirement: ClientRequirement,
  benchEmployees: BenchEmployee[],
  options?: { includeFullyAllocated?: boolean; referenceDate?: Date }
): BenchMatchResult[] {
  const refDate = options?.referenceDate ?? new Date();
  const reqSkills = requirement.requiredSkills.filter(Boolean);
  const prefSkills = requirement.preferredSkills.filter(Boolean);

  const results: BenchMatchResult[] = [];

  for (const emp of benchEmployees) {
    const availableCapacityPercent = Math.max(0, 100 - emp.allocationPercent);
    if (!options?.includeFullyAllocated && availableCapacityPercent <= 0) {
      continue;
    }

    const allEmpSkills = [...emp.primarySkills, ...emp.secondarySkills];

    const matchedRequiredSkills: string[] = [];
    const missingRequiredSkills: string[] = [];
    for (const reqSkill of reqSkills) {
      if (allEmpSkills.some((s) => skillsOverlap(s, reqSkill))) {
        matchedRequiredSkills.push(reqSkill);
      } else {
        missingRequiredSkills.push(reqSkill);
      }
    }

    const matchedPreferredSkills = prefSkills.filter((prefSkill) =>
      allEmpSkills.some((s) => skillsOverlap(s, prefSkill))
    );

    const requiredSkillScore =
      reqSkills.length > 0 ? Math.round((matchedRequiredSkills.length / reqSkills.length) * 100) : 100;

    const preferredSkillScore =
      prefSkills.length > 0 ? Math.round((matchedPreferredSkills.length / prefSkills.length) * 100) : 100;

    // Experience fit (15%)
    let experienceScore = 100;
    if (emp.totalExperienceYears < requirement.minExperienceYears) {
      const gap = requirement.minExperienceYears - emp.totalExperienceYears;
      experienceScore = Math.max(20, Math.round(100 - gap * 25));
    }

    // Availability / capacity fit (15%)
    let availabilityScore = 0;
    if (availableCapacityPercent === 100 && emp.benchStatus === 'available') {
      availabilityScore = 100;
    } else if (emp.benchStatus === 'notice_rolloff') {
      availabilityScore = Math.max(70, availableCapacityPercent);
    } else if (availableCapacityPercent >= 50) {
      availabilityScore = 75;
    } else if (availableCapacityPercent > 0) {
      availabilityScore = 45;
    } else {
      availabilityScore = 0;
    }

    // Location & work mode compatibility (10%)
    let locationScore = 60;
    if (requirement.workMode === 'Remote' || emp.workMode === 'Remote') {
      locationScore = 100;
    } else if (emp.location.trim().toLowerCase() === requirement.location.trim().toLowerCase()) {
      locationScore = 100;
    } else if (requirement.workMode === 'Hybrid') {
      locationScore = 70;
    } else {
      locationScore = 40;
    }

    const matchScore = Math.min(
      100,
      Math.max(
        0,
        Math.round(
          requiredSkillScore * 0.5 +
            preferredSkillScore * 0.1 +
            experienceScore * 0.15 +
            availabilityScore * 0.15 +
            locationScore * 0.1
        )
      )
    );

    const benchAgingDays = emp.benchStatus === 'allocated' ? 0 : calculateBenchAgingDays(emp.benchSince, refDate);

    const reasons: string[] = [];
    reasons.push(
      `Covers ${matchedRequiredSkills.length}/${reqSkills.length || 0} required skills (${requiredSkillScore}%).`
    );
    if (emp.totalExperienceYears >= requirement.minExperienceYears) {
      reasons.push(`${emp.totalExperienceYears} yrs exp meets ${requirement.minExperienceYears}+ yrs minimum.`);
    } else {
      reasons.push(
        `${emp.totalExperienceYears} yrs exp is ${(requirement.minExperienceYears - emp.totalExperienceYears).toFixed(1)} yrs below target.`
      );
    }
    reasons.push(`${availableCapacityPercent}% internal capacity available (${emp.benchStatus.replace(/_/g, ' ')}).`);
    if (benchAgingDays >= 30) {
      reasons.push(`Priority bench aging: ${benchAgingDays} days awaiting allocation.`);
    }

    let recommendation: BenchMatchResult['recommendation'] = 'low_fit';
    if (matchScore >= 80 && availableCapacityPercent >= 50) {
      recommendation = 'strong_fit';
    } else if (matchScore >= 60 && availableCapacityPercent > 0) {
      recommendation = 'good_fit';
    } else if (matchScore >= 45 && availableCapacityPercent > 0) {
      recommendation = 'partial_fit';
    }

    results.push({
      employeeId: emp.id,
      employeeCode: emp.employeeCode,
      name: emp.name,
      title: emp.title,
      department: emp.department,
      location: emp.location,
      workMode: emp.workMode,
      benchStatus: emp.benchStatus,
      currentAllocationPercent: emp.allocationPercent,
      availableCapacityPercent,
      benchAgingDays,
      totalExperienceYears: emp.totalExperienceYears,
      matchScore,
      matchedRequiredSkills,
      missingRequiredSkills,
      matchedPreferredSkills,
      breakdown: {
        requiredSkills: requiredSkillScore,
        preferredSkills: preferredSkillScore,
        experience: experienceScore,
        availability: availabilityScore,
        location: locationScore,
      },
      recommendation,
      reasons,
    });
  }

  // Rank primarily by matchScore, breaking ties by higher available capacity and longer bench aging
  return results.sort((a, b) => {
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    if (b.availableCapacityPercent !== a.availableCapacityPercent) {
      return b.availableCapacityPercent - a.availableCapacityPercent;
    }
    return b.benchAgingDays - a.benchAgingDays;
  });
}
