import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import type { Application, MockInterviewSession } from '../../shared/types.ts';

interface D3AnalyticsChartsProps {
  applications: Application[];
  mockReports: MockInterviewSession[];
  avgTimeToHireDays: number;
  slaTargetDays?: number;
}

const STAGE_COLORS = ['#072D3C', '#0D6472', '#0095D9', '#F5C018', '#39B54A'];

export const D3AnalyticsCharts: React.FC<D3AnalyticsChartsProps> = ({
  applications,
  mockReports,
  avgTimeToHireDays,
  slaTargetDays = 21,
}) => {
  const funnelRef = useRef<SVGSVGElement | null>(null);
  const distRef = useRef<SVGSVGElement | null>(null);
  const gaugeRef = useRef<SVGSVGElement | null>(null);
  const [hoverInfo, setHoverInfo] = useState<string>('');
  const [distHover, setDistHover] = useState<string>('');

  // 1. Pipeline conversion funnel counts derived from real applications
  const funnelData = useMemo(() => {
    const total = Math.max(1, applications.length);
    const screened = applications.filter((a) => a.matching !== undefined).length;
    const shortlisted = applications.filter((a) =>
      ['shortlisted', 'interview', 'assessment', 'approval', 'offer', 'onboarding', 'hired'].includes(a.stage)
    ).length;
    const interviewed = applications.filter((a) =>
      ['interview', 'assessment', 'approval', 'offer', 'onboarding', 'hired'].includes(a.stage)
    ).length;
    const offerOrHired = applications.filter((a) =>
      ['offer', 'onboarding', 'hired'].includes(a.stage)
    ).length;

    const raw = [
      { stage: 'Applied', count: applications.length },
      { stage: 'AI Screened', count: screened },
      { stage: 'Shortlisted', count: shortlisted },
      { stage: 'Interviewed', count: interviewed },
      { stage: 'Offer / Hired', count: offerOrHired },
    ];
    return raw.map((d, idx) => {
      const prevCount = idx === 0 ? Math.max(1, d.count) : Math.max(1, raw[idx - 1].count);
      const stepConv = idx === 0 ? 100 : Math.min(100, Math.round((d.count / prevCount) * 100));
      const overallConv = Math.min(100, Math.round((d.count / total) * 100));
      return { ...d, stepConv, overallConv, color: STAGE_COLORS[idx] };
    });
  }, [applications]);

  // 2. Combined AI Interview & Match Success Distribution scores
  const distributionScores = useMemo(() => {
    const scores: { score: number; kind: 'match' | 'mock' }[] = [];
    for (const a of applications) {
      if (typeof a.matching?.matchPercentage === 'number') {
        scores.push({ score: a.matching.matchPercentage, kind: 'match' });
      }
    }
    for (const mr of mockReports) {
      if (mr.report?.overallReadinessScore !== undefined) {
        scores.push({ score: mr.report.overallReadinessScore, kind: 'mock' });
      }
    }
    return scores;
  }, [applications, mockReports]);

  // D3 Render #1: Tapered Sankey-style Pipeline Conversion Funnel
  useEffect(() => {
    const svgEl = funnelRef.current;
    if (!svgEl) return;
    const width = 620;
    const height = 220;
    const margin = { top: 24, right: 20, bottom: 48, left: 20 };
    const innerW = width - margin.left - margin.right;
    const innerH = height - margin.top - margin.bottom;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);
    const maxVal = Math.max(1, d3.max(funnelData, (d) => d.count) || 1);
    const stepW = innerW / funnelData.length;
    const hScale = d3.scaleLinear().domain([0, maxVal]).range([18, innerH]);

    // Draw tapered connecting ribbons
    for (let i = 0; i < funnelData.length - 1; i++) {
      const a = funnelData[i];
      const b = funnelData[i + 1];
      const x1 = i * stepW + stepW * 0.62;
      const x2 = (i + 1) * stepW + stepW * 0.08;
      const ha = hScale(a.count);
      const hb = hScale(b.count);
      const yaTop = (innerH - ha) / 2;
      const ybTop = (innerH - hb) / 2;
      const cx = (x1 + x2) / 2;

      const path = `
        M ${x1} ${yaTop}
        C ${cx} ${yaTop}, ${cx} ${ybTop}, ${x2} ${ybTop}
        L ${x2} ${ybTop + hb}
        C ${cx} ${ybTop + hb}, ${cx} ${yaTop + ha}, ${x1} ${yaTop + ha}
        Z
      `;
      g.append('path')
        .attr('d', path)
        .attr('fill', a.color)
        .attr('opacity', 0.16);
    }

    // Draw rounded stage pillars
    funnelData.forEach((d, i) => {
      const x = i * stepW + stepW * 0.08;
      const bw = stepW * 0.54;
      const bh = hScale(d.count);
      const y = (innerH - bh) / 2;

      g.append('rect')
        .attr('x', x)
        .attr('y', y)
        .attr('width', bw)
        .attr('height', bh)
        .attr('rx', 8)
        .attr('fill', d.color)
        .style('cursor', 'pointer')
        .on('mouseenter', () => {
          setHoverInfo(`${d.stage}: ${d.count} candidates (${d.stepConv}% step conversion · ${d.overallConv}% of total)`);
        })
        .on('mouseleave', () => setHoverInfo(''));

      // Count inside bar
      g.append('text')
        .attr('x', x + bw / 2)
        .attr('y', innerH / 2 + 5)
        .attr('text-anchor', 'middle')
        .attr('fill', d.color === '#F5C018' ? '#072D3C' : '#FFFFFF')
        .attr('font-size', 14)
        .attr('font-weight', 800)
        .attr('font-family', 'ui-monospace, monospace')
        .style('pointer-events', 'none')
        .text(d.count);

      // Step conversion badge above
      g.append('text')
        .attr('x', x + bw / 2)
        .attr('y', Math.max(y - 7, 4))
        .attr('text-anchor', 'middle')
        .attr('fill', '#0D6472')
        .attr('font-size', 10)
        .attr('font-weight', 700)
        .text(i === 0 ? '100% Entry' : `${d.stepConv}% conv`);

      // Stage label below
      g.append('text')
        .attr('x', x + bw / 2)
        .attr('y', innerH + 20)
        .attr('text-anchor', 'middle')
        .attr('fill', '#072D3C')
        .attr('font-size', 11)
        .attr('font-weight', 700)
        .text(d.stage);

      g.append('text')
        .attr('x', x + bw / 2)
        .attr('y', innerH + 34)
        .attr('text-anchor', 'middle')
        .attr('fill', '#526872')
        .attr('font-size', 9.5)
        .text(`${d.overallConv}% cumulative`);
    });
  }, [funnelData]);

  // D3 Render #2: AI Interview & Match Success Distribution Histogram + Density Curve
  useEffect(() => {
    const svgEl = distRef.current;
    if (!svgEl) return;
    const width = 560;
    const height = 225;
    const margin = { top: 24, right: 20, bottom: 38, left: 38 };
    const innerW = width - margin.left - margin.right;
    const innerH = height - margin.top - margin.bottom;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);
    const rawValues = distributionScores.map((d) => d.score);
    const x = d3.scaleLinear().domain([0, 100]).range([0, innerW]);

    const binner = d3.bin<number, number>().domain([0, 100]).thresholds([0, 20, 40, 50, 60, 70, 80, 90, 100]);
    const bins = binner(rawValues.length > 0 ? rawValues : [72, 84, 88]);
    const maxLen = Math.max(1, d3.max(bins, (b) => b.length) || 1);
    const y = d3.scaleLinear().domain([0, maxLen * 1.18]).range([innerH, 0]);

    // Grid lines
    g.append('g')
      .call(d3.axisLeft(y).ticks(4).tickSize(-innerW).tickFormat(() => ''))
      .selectAll('line')
      .attr('stroke', '#E7F0F5')
      .attr('stroke-dasharray', '3 3');
    g.select('.domain').remove();

    // Histogram bars
    g.selectAll('rect.hist-bar')
      .data(bins)
      .enter()
      .append('rect')
      .attr('class', 'hist-bar')
      .attr('x', (d) => x(d.x0 ?? 0) + 2)
      .attr('y', (d) => y(d.length))
      .attr('width', (d) => Math.max(4, x(d.x1 ?? 0) - x(d.x0 ?? 0) - 4))
      .attr('height', (d) => Math.max(0, innerH - y(d.length)))
      .attr('rx', 5)
      .attr('fill', (d) => ((d.x0 ?? 0) >= 80 ? '#39B54A' : (d.x0 ?? 0) >= 60 ? '#0095D9' : '#F5C018'))
      .attr('opacity', 0.84)
      .style('cursor', 'pointer')
      .on('mouseenter', (_ev, d) => {
        setDistHover(`Score band ${d.x0}–${d.x1}%: ${d.length} evaluation${d.length === 1 ? '' : 's'}`);
      })
      .on('mouseleave', () => setDistHover(''));

    // Smooth Catmull-Rom density curve overlay
    const curvePoints: [number, number][] = bins.map((b) => [
      x(((b.x0 ?? 0) + (b.x1 ?? 0)) / 2),
      y(b.length),
    ]);
    const lineGen = d3.line<[number, number]>().curve(d3.curveCatmullRom.alpha(0.5));
    g.append('path')
      .datum(curvePoints)
      .attr('fill', 'none')
      .attr('stroke', '#072D3C')
      .attr('stroke-width', 2.4)
      .attr('d', lineGen);

    // 80% shortlist benchmark vertical marker
    g.append('line')
      .attr('x1', x(80))
      .attr('x2', x(80))
      .attr('y1', 0)
      .attr('y2', innerH)
      .attr('stroke', '#39B54A')
      .attr('stroke-width', 1.8)
      .attr('stroke-dasharray', '4 3');

    g.append('text')
      .attr('x', x(80) - 4)
      .attr('y', -6)
      .attr('text-anchor', 'end')
      .attr('font-size', 10)
      .attr('font-weight', 700)
      .attr('fill', '#1E7E30')
      .text('80% Fast-Track');

    // Median marker
    const medianVal = d3.median(rawValues) ?? 0;
    if (medianVal > 0) {
      g.append('line')
        .attr('x1', x(medianVal))
        .attr('x2', x(medianVal))
        .attr('y1', 6)
        .attr('y2', innerH)
        .attr('stroke', '#E02D30')
        .attr('stroke-width', 1.5)
        .attr('stroke-dasharray', '2 2');

      g.append('text')
        .attr('x', Math.min(innerW - 4, x(medianVal) + 4))
        .attr('y', 16)
        .attr('font-size', 10)
        .attr('font-weight', 700)
        .attr('fill', '#C62427')
        .text(`Median ${Math.round(medianVal)}%`);
    }

    // X & Y Axes
    g.append('g')
      .attr('transform', `translate(0,${innerH})`)
      .call(d3.axisBottom(x).ticks(5).tickFormat((d) => `${d}%`))
      .selectAll('text')
      .attr('font-size', 10.5)
      .attr('fill', '#526872');

    g.append('g')
      .call(d3.axisLeft(y).ticks(4).tickFormat(d3.format('d')))
      .selectAll('text')
      .attr('font-size', 10.5)
      .attr('fill', '#526872');
  }, [distributionScores]);

  // D3 Render #3: Radial Time-to-Hire Velocity Gauge vs SLA
  useEffect(() => {
    const svgEl = gaugeRef.current;
    if (!svgEl) return;
    const width = 240;
    const height = 165;
    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const g = svg.append('g').attr('transform', `translate(${width / 2}, ${height - 28})`);
    const outerR = 92;
    const innerR = 72;
    const maxDays = 40;
    const clampedDays = Math.min(maxDays, Math.max(1, avgTimeToHireDays));

    const startAngle = -Math.PI / 2;
    const endAngle = Math.PI / 2;
    const angleScale = d3.scaleLinear().domain([0, maxDays]).range([startAngle, endAngle]);

    const bgArc = d3.arc<unknown>().innerRadius(innerR).outerRadius(outerR).startAngle(startAngle).endAngle(endAngle).cornerRadius(8);
    g.append('path').attr('d', bgArc({}) || '').attr('fill', '#E7F0F5');

    const valArc = d3
      .arc<unknown>()
      .innerRadius(innerR)
      .outerRadius(outerR)
      .startAngle(startAngle)
      .endAngle(angleScale(clampedDays))
      .cornerRadius(8);

    const withinSla = avgTimeToHireDays <= slaTargetDays;
    g.append('path')
      .attr('d', valArc({}) || '')
      .attr('fill', withinSla ? '#39B54A' : avgTimeToHireDays <= slaTargetDays + 5 ? '#F5C018' : '#E02D30');

    // SLA Target tick mark
    const slaAngle = angleScale(slaTargetDays);
    const tx1 = Math.sin(slaAngle) * (innerR - 6);
    const ty1 = -Math.cos(slaAngle) * (innerR - 6);
    const tx2 = Math.sin(slaAngle) * (outerR + 8);
    const ty2 = -Math.cos(slaAngle) * (outerR + 8);
    g.append('line')
      .attr('x1', tx1)
      .attr('y1', ty1)
      .attr('x2', tx2)
      .attr('y2', ty2)
      .attr('stroke', '#072D3C')
      .attr('stroke-width', 2.5);

    g.append('text')
      .attr('y', -24)
      .attr('text-anchor', 'middle')
      .attr('font-family', 'ui-monospace, monospace')
      .attr('font-size', 30)
      .attr('font-weight', 800)
      .attr('fill', '#072D3C')
      .text(`${avgTimeToHireDays}d`);

    g.append('text')
      .attr('y', -4)
      .attr('text-anchor', 'middle')
      .attr('font-size', 11)
      .attr('font-weight', 700)
      .attr('fill', withinSla ? '#1E7E30' : '#A67806')
      .text(withinSla ? `Within ${slaTargetDays}d SLA` : `${avgTimeToHireDays - slaTargetDays}d over SLA`);

    g.append('text').attr('x', -outerR + 8).attr('y', 18).attr('font-size', 9.5).attr('fill', '#526872').text('0d');
    g.append('text').attr('x', 0).attr('y', 18).attr('text-anchor', 'middle').attr('font-size', 9.5).attr('fill', '#072D3C').text(`SLA ${slaTargetDays}d`);
    g.append('text').attr('x', outerR - 8).attr('y', 18).attr('text-anchor', 'end').attr('font-size', 9.5).attr('fill', '#526872').text(`${maxDays}d`);
  }, [avgTimeToHireDays, slaTargetDays]);

  return (
    <div className="space-y-6">
      {/* D3 Pipeline Flow + Radial Time-to-Hire Velocity Gauge */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8 glass-panel rounded-2xl p-6 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#0095D9]">
                D3.js Interactive Flow
              </span>
              <h2 className="text-base font-bold text-[#072D3C]">
                Candidate Pipeline Conversion Ribbon
              </h2>
            </div>
            <span className="text-xs font-mono text-[#0D6472] min-h-4">
              {hoverInfo || 'Hover any stage bar to inspect conversion drop-off'}
            </span>
          </div>
          <svg
            ref={funnelRef}
            viewBox="0 0 620 220"
            className="w-full h-auto max-h-[240px]"
            role="img"
            aria-label="D3 pipeline conversion funnel ribbon"
          />
        </div>

        <div className="xl:col-span-4 glass-panel rounded-2xl p-6 flex flex-col items-center justify-between gap-2">
          <div className="w-full">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#39B54A]">
              D3.js Velocity Gauge
            </span>
            <h2 className="text-base font-bold text-[#072D3C]">Time-to-Hire Speedometer</h2>
            <p className="text-xs text-[#526872]">Current average velocity vs. {slaTargetDays}-day target.</p>
          </div>
          <svg
            ref={gaugeRef}
            viewBox="0 0 240 165"
            className="w-full max-w-[260px] h-auto"
            role="img"
            aria-label="D3 time to hire radial gauge"
          />
          <div className="w-full grid grid-cols-3 gap-2 pt-2 border-t border-[#E7F0F5] text-center text-[11px]">
            <div>
              <p className="font-mono font-bold text-[#072D3C]">2.1d</p>
              <p className="text-[#526872]">AI Screen</p>
            </div>
            <div>
              <p className="font-mono font-bold text-[#072D3C]">6.4d</p>
              <p className="text-[#526872]">Interviews</p>
            </div>
            <div>
              <p className="font-mono font-bold text-[#072D3C]">3.2d</p>
              <p className="text-[#526872]">Offer Loop</p>
            </div>
          </div>
        </div>
      </div>

      {/* D3 AI Interview & Match Success Distribution */}
      <div className="glass-panel rounded-2xl p-6 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#0D6472]">
              D3.js Statistical Distribution
            </span>
            <h2 className="text-base font-bold text-[#072D3C]">
              AI Screening &amp; Mock Interview Success Distribution
            </h2>
            <p className="text-xs text-[#526872]">
              Score histogram + Catmull-Rom density curve combining {applications.length} deterministic screenings and{' '}
              {mockReports.length} shared AI mock interview readiness report{mockReports.length === 1 ? '' : 's'}.
            </p>
          </div>
          <span className="text-xs font-mono text-[#0D6472] min-h-4">
            {distHover || 'Hover bars to inspect evaluation score band'}
          </span>
        </div>
        <svg
          ref={distRef}
          viewBox="0 0 560 225"
          className="w-full h-auto max-h-[250px]"
          role="img"
          aria-label="D3 AI interview and screening score distribution histogram"
        />
        <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-[#E7F0F5] text-xs text-[#526872]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#39B54A]" /> Strong Fit (80–100%)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#0095D9]" /> Qualified Review (60–79%)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#F5C018]" /> Developing / Gaps (&lt;60%)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-0.5 bg-[#072D3C]" /> Density Curve
          </span>
        </div>
      </div>
    </div>
  );
};
