import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

interface PageSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
  table?: string[][];
}

async function buildStyledPdf(title: string, subtitle: string, pages: PageSection[][]): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 612;
  const pageHeight = 792;
  const marginX = 52;
  const maxWidth = pageWidth - marginX * 2;

  const wrapText = (text: string, f: typeof font, size: number, width: number): string[] => {
    const words = text.split(/\s+/);
    const lines: string[] = [];
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (f.widthOfTextAtSize(candidate, size) <= width) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
    return lines;
  };

  pages.forEach((sections, pageIndex) => {
    const page = pdfDoc.addPage([pageWidth, pageHeight]);
    let y = pageHeight - 54;

    if (pageIndex === 0) {
      page.drawText('MERIDIAN CLOUD', {
        x: marginX,
        y,
        size: 9,
        font: bold,
        color: rgb(0.11, 0.31, 0.85),
      });
      y -= 24;
      page.drawText(title, {
        x: marginX,
        y,
        size: 20,
        font: bold,
        color: rgb(0.06, 0.09, 0.16),
      });
      y -= 18;
      page.drawText(subtitle, {
        x: marginX,
        y,
        size: 11,
        font,
        color: rgb(0.39, 0.45, 0.55),
      });
      y -= 16;
      page.drawLine({
        start: { x: marginX, y },
        end: { x: pageWidth - marginX, y },
        thickness: 0.75,
        color: rgb(0.88, 0.91, 0.94),
      });
      y -= 26;
    }

    for (const section of sections) {
      page.drawText(section.heading, {
        x: marginX,
        y,
        size: 13,
        font: bold,
        color: rgb(0.06, 0.09, 0.16),
      });
      y -= 18;

      for (const p of section.paragraphs) {
        const lines = wrapText(p, font, 10, maxWidth);
        for (const line of lines) {
          page.drawText(line, {
            x: marginX,
            y,
            size: 10,
            font,
            color: rgb(0.2, 0.25, 0.33),
          });
          y -= 14;
        }
        y -= 6;
      }

      if (section.bullets) {
        for (const b of section.bullets) {
          const lines = wrapText(`- ${b}`, font, 10, maxWidth - 10);
          for (const line of lines) {
            page.drawText(line, {
              x: marginX + 10,
              y,
              size: 10,
              font,
              color: rgb(0.2, 0.25, 0.33),
            });
            y -= 14;
          }
          y -= 2;
        }
        y -= 6;
      }

      if (section.table) {
        const colCount = section.table[0].length;
        const colWidth = maxWidth / colCount;
        section.table.forEach((row, rIdx) => {
          const rowY = y;
          if (rIdx === 0) {
            page.drawRectangle({
              x: marginX,
              y: rowY - 4,
              width: maxWidth,
              height: 18,
              color: rgb(0.95, 0.96, 0.98),
            });
          }
          row.forEach((cell, cIdx) => {
            page.drawText(cell, {
              x: marginX + cIdx * colWidth + 6,
              y: rowY + 1,
              size: 9,
              font: rIdx === 0 ? bold : font,
              color: rgb(0.06, 0.09, 0.16),
            });
          });
          page.drawLine({
            start: { x: marginX, y: rowY - 5 },
            end: { x: pageWidth - marginX, y: rowY - 5 },
            thickness: 0.5,
            color: rgb(0.88, 0.91, 0.94),
          });
          y -= 20;
        });
        y -= 12;
      }

      y -= 10;
    }

    page.drawText(`Page ${pageIndex + 1} of ${pages.length}  |  Meridian Cloud Reference Document`, {
      x: marginX,
      y: 32,
      size: 8.5,
      font,
      color: rgb(0.58, 0.64, 0.72),
    });
  });

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

export async function generateSampleReportPdf(): Promise<{ fileName: string; buffer: Buffer }> {
  const buffer = await buildStyledPdf(
    '2026 Annual Technical & Financial Report',
    'Meridian Cloud Platform  |  Fiscal Year Ended December 31, 2026',
    [
      [
        {
          heading: '1. Executive Summary',
          paragraphs: [
            'Meridian Cloud delivered $48.6 million in annual recurring revenue (ARR) in fiscal year 2026, representing 38% year-over-year growth compared to $35.2 million in FY 2025. Enterprise adoption accelerated across healthcare, financial services, and manufacturing workloads.',
            'Net revenue retention reached 124%, driven by multi-region replication upgrades and increased adoption of the Meridian Vector Search engine. Operating margin improved from 4.2% to 11.8% following GPU cluster consolidation.',
          ],
          table: [
            ['Metric', 'FY 2025', 'FY 2026', 'YoY Change'],
            ['Annual Recurring Revenue', '$35.2M', '$48.6M', '+38.1%'],
            ['Net Revenue Retention', '117%', '124%', '+7 pts'],
            ['Gross Margin', '74.5%', '79.2%', '+4.7 pts'],
            ['Operating Margin', '4.2%', '11.8%', '+7.6 pts'],
            ['Active Enterprise Accounts', '214', '318', '+48.6%'],
          ],
        },
        {
          heading: '2. Platform Performance & Reliability',
          paragraphs: [
            'Across all six production regions (US-East, US-West, EU-Central, EU-West, AP-South, and AP-Northeast), Meridian Cloud recorded 99.97% aggregate uptime during FY 2026, exceeding the 99.95% target outlined in the standard customer SLA.',
            'Median vector query latency decreased from 42 ms in Q1 2026 to 19 ms in Q4 2026 after introducing quantized HNSW indexes and adaptive connection pooling.',
          ],
          bullets: [
            'P99 API response latency: 118 ms across 14.2 billion annual API requests.',
            'Average failover time during regional drills: 22 seconds (target: under 60 seconds).',
            'Zero customer data loss incidents reported throughout calendar year 2026.',
          ],
        },
      ],
      [
        {
          heading: '3. Strategic Roadmap & Capital Allocation',
          paragraphs: [
            'For fiscal year 2027, Meridian Cloud plans to invest $14.0 million in research and development, prioritizing automated schema governance, customer-managed encryption keys (CMEK), and zero-downtime region migrations.',
            'Two new European data centers—located in Zurich and Stockholm—are scheduled to enter general availability in Q3 2027 to support data-residency requirements for regulated institutions.',
          ],
          table: [
            ['Investment Area', 'FY 2027 Budget', 'Target Milestone'],
            ['Core Engine & HNSW v3', '$5.8M', 'Q2 2027'],
            ['Security & CMEK Support', '$3.9M', 'Q1 2027'],
            ['Zurich & Stockholm Regions', '$2.7M', 'Q3 2027'],
            ['Developer Tooling & SDKs', '$1.6M', 'Q4 2027'],
          ],
        },
        {
          heading: '4. Key Risks & Mitigation Strategy',
          paragraphs: [
            'Management identified three primary operational risks heading into FY 2027: cloud egress cost volatility, tightening cross-border privacy legislation, and extended enterprise procurement cycles averaging 94 days.',
            'To mitigate egress expenses, Meridian signed a three-year multi-cloud interconnect commitment projected to cut outbound bandwidth spend by 26% starting January 2027. Legal compliance teams completed readiness reviews for updated EU AI governance guidelines ahead of the August 2027 deadline.',
          ],
        },
      ],
    ]
  );

  return {
    fileName: 'Meridian_Cloud_2026_Annual_Report.pdf',
    buffer,
  };
}

export async function generateSampleSlaPdf(): Promise<{ fileName: string; buffer: Buffer }> {
  const buffer = await buildStyledPdf(
    'Security & Service Level Specification',
    'Meridian Cloud Enterprise Tier  |  Version 3.2  |  Effective January 1, 2027',
    [
      [
        {
          heading: '1. Availability Commitments & Credits',
          paragraphs: [
            'Meridian Cloud guarantees 99.95% monthly uptime for Standard Enterprise workspaces and 99.99% monthly uptime for Multi-Region Critical Tier deployments. Planned maintenance windows are excluded when announced at least 72 hours in advance.',
            'If monthly availability falls below the committed threshold, customers may request service credits within 30 calendar days after the end of the affected billing month.',
          ],
          table: [
            ['Monthly Uptime', 'Standard Enterprise', 'Critical Tier', 'Credit Rate'],
            ['99.90% - 99.94%', 'Below SLA', 'Below SLA', '10% credit'],
            ['99.50% - 99.89%', 'Below SLA', 'Below SLA', '25% credit'],
            ['Below 99.50%', 'Severe Breach', 'Severe Breach', '50% credit'],
          ],
        },
        {
          heading: '2. Incident Response Targets',
          paragraphs: [
            'Security and availability incidents are classified by customer impact severity. Automated paging routes Severity 1 alerts to on-call infrastructure engineers within 60 seconds.',
          ],
          bullets: [
            'Severity 1 (Full outage or data risk): 15-minute initial response, updates every 30 minutes.',
            'Severity 2 (Partial degradation): 1-hour initial response, updates every 2 hours.',
            'Severity 3 (Minor defect or inquiry): 1 business day response via support portal.',
          ],
        },
      ],
      [
        {
          heading: '3. Encryption & Data Residency',
          paragraphs: [
            'All customer documents, chunks, and vector embeddings are encrypted in transit using TLS 1.3 and at rest using AES-256-GCM. Encryption keys rotate automatically every 90 days. Customer-managed encryption keys (CMEK) are scheduled for Q1 2027.',
            'Data residency pinning guarantees that primary storage and backups remain within the chosen region (US, EU, or AP). Automated failover does not cross sovereign boundaries without explicit administrator opt-in.',
          ],
        },
        {
          heading: '4. Audit Rights, Retention & Discrepancy Notes',
          paragraphs: [
            'Enterprise customers retain full ownership of uploaded files and derived indexes. Upon account termination, customer data is cryptographically erased within 30 days, with immutable backups purged within 60 days.',
            'Note on uptime targets: The FY 2026 Annual Report cites 99.97% actual uptime against the 99.95% Standard SLA. Critical Tier customers require 99.99% uptime, which would require additional multi-region active-active failover improvements during FY 2027.',
          ],
          bullets: [
            'SOC 2 Type II and ISO 27001 audit reports refreshed annually every October.',
            'Annual third-party penetration testing conducted by an independent CREST-accredited firm.',
            'Recommended regional failover target for Critical Tier: under 15 seconds (compared to 22 seconds observed in FY 2026 drills).',
          ],
        },
      ],
    ]
  );

  return {
    fileName: 'Meridian_Cloud_Security_and_SLA_v3.2.pdf',
    buffer,
  };
}
