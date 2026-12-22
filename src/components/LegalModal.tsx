import React, { useState } from 'react';
import { ExternalLink, FileText, Scale, ShieldCheck } from 'lucide-react';
import {
  getPrivacyPolicy,
  getTermsOfService,
  OPEN_SOURCE_LICENSES,
} from '../core/legal/legalContent';
import type { Locale } from '../core/storage/types';
import { Modal } from '../design-system/components/Modal';

export type LegalTab = 'privacy' | 'terms' | 'licenses';

interface LegalModalProps {
  open: boolean;
  initialTab?: LegalTab;
  locale: Locale;
  onClose: () => void;
}

export const LegalModal: React.FC<LegalModalProps> = ({
  open,
  initialTab = 'privacy',
  locale,
  onClose,
}) => {
  const [tab, setTab] = useState<LegalTab>(initialTab);
  const es = locale === 'es';

  // Keep active tab synced when re-opened on a specific tab
  React.useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  const privacy = getPrivacyPolicy(locale);
  const terms = getTermsOfService(locale);
  const activeDoc = tab === 'privacy' ? privacy : terms;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={es ? 'Privacidad, Términos y Licencias' : 'Privacy, Terms & Licenses'}
    >
      <div className="eq-stack" style={{ maxHeight: '72vh', overflowY: 'auto', paddingRight: 4 }}>
        <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`eq-pill ${tab === 'privacy' ? 'eq-pill--active' : ''}`}
            style={{ padding: '6px 12px', fontSize: '0.78rem' }}
            onClick={() => setTab('privacy')}
          >
            <ShieldCheck size={14} /> {es ? 'Privacidad' : 'Privacy'}
          </button>
          <button
            type="button"
            className={`eq-pill ${tab === 'terms' ? 'eq-pill--active' : ''}`}
            style={{ padding: '6px 12px', fontSize: '0.78rem' }}
            onClick={() => setTab('terms')}
          >
            <FileText size={14} /> {es ? 'Términos' : 'Terms'}
          </button>
          <button
            type="button"
            className={`eq-pill ${tab === 'licenses' ? 'eq-pill--active' : ''}`}
            style={{ padding: '6px 12px', fontSize: '0.78rem' }}
            onClick={() => setTab('licenses')}
          >
            <Scale size={14} /> {es ? 'Código Abierto' : 'Open Source'}
          </button>
        </div>

        {tab === 'licenses' ? (
          <div className="eq-stack-sm">
            <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              {es
                ? 'ELOQUEST utiliza software de código abierto. A continuación se incluyen las licencias y créditos:'
                : 'ELOQUEST is built with open-source software. Full attributions and upstream licenses:'}
            </p>
            {OPEN_SOURCE_LICENSES.map((entry) => (
              <div
                key={entry.name}
                className="eq-card eq-card--subtle eq-stack-sm"
                style={{ padding: 14, gap: 6 }}
              >
                <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '0.88rem' }}>{entry.name}</strong>
                  <span className="eq-badge eq-badge--forest eq-mono">{entry.license}</span>
                </div>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  {entry.notes[locale]}
                </p>
                <a
                  href={entry.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="eq-row"
                  style={{ fontSize: '0.76rem', color: 'var(--accent-primary)', gap: 4 }}
                >
                  {entry.url} <ExternalLink size={12} />
                </a>
              </div>
            ))}
          </div>
        ) : (
          <div className="eq-stack-sm">
            <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 6 }}>
              <span className="eq-badge eq-badge--forest">
                {es ? 'Vigente desde' : 'Effective'}: {activeDoc.effectiveDate}
              </span>
              <a
                href={`/${tab}?lang=${locale}`}
                target="_blank"
                rel="noopener noreferrer"
                className="eq-row"
                style={{ fontSize: '0.76rem', color: 'var(--accent-primary)', gap: 4 }}
              >
                {es ? 'Abrir página pública' : 'Open standalone page'} <ExternalLink size={12} />
              </a>
            </div>

            <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              {activeDoc.subtitle}
            </p>

            {activeDoc.sections.map((sec) => (
              <div
                key={sec.heading}
                className="eq-card eq-card--subtle eq-stack-sm"
                style={{ padding: 14, gap: 6 }}
              >
                <h4 style={{ fontSize: '0.9rem' }}>{sec.heading}</h4>
                {sec.paragraphs.map((p, idx) => (
                  <p key={idx} style={{ fontSize: '0.81rem', color: 'var(--text-secondary)' }}>
                    {p}
                  </p>
                ))}
                {sec.bullets && (
                  <ul
                    style={{
                      paddingLeft: 18,
                      margin: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    {sec.bullets.map((b, idx) => (
                      <li
                        key={idx}
                        style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}
                      >
                        {b}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
};
