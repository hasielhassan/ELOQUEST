import React, { useId, useState } from 'react';
import { ExternalLink, FileText, Scale, ShieldCheck } from 'lucide-react';
import { t } from '../core/i18n/translations';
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
  const [overrideTab, setOverrideTab] = useState<LegalTab | null>(null);
  const baseId = useId();
  const es = locale === 'es';
  const tab: LegalTab = overrideTab ?? initialTab;

  const handleClose = () => {
    setOverrideTab(null);
    onClose();
  };

  const privacy = getPrivacyPolicy(locale);
  const terms = getTermsOfService(locale);
  const activeDoc = tab === 'privacy' ? privacy : terms;

  const tabs: Array<{ id: LegalTab; label: string; icon: React.ReactNode }> = [
    {
      id: 'privacy',
      label: t(locale, 'profilePrivacyPolicy'),
      icon: <ShieldCheck size={14} aria-hidden="true" />,
    },
    {
      id: 'terms',
      label: t(locale, 'profileTermsOfService'),
      icon: <FileText size={14} aria-hidden="true" />,
    },
    {
      id: 'licenses',
      label: t(locale, 'profileOpenSourceLicenses'),
      icon: <Scale size={14} aria-hidden="true" />,
    },
  ];

  const standaloneHref = es ? `/es/${tab}` : `/${tab}`;

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={es ? 'Privacidad, términos y licencias' : 'Privacy, terms & licenses'}
      closeLabel={t(locale, 'modalClose')}
    >
      <div className="eq-stack" style={{ maxHeight: '72dvh', overflowY: 'auto', paddingRight: 4 }}>
        <div
          className="eq-row"
          role="tablist"
          aria-label={es ? 'Secciones legales' : 'Legal sections'}
          style={{ gap: 6, flexWrap: 'wrap' }}
        >
          {tabs.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                id={`${baseId}-tab-${item.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`${baseId}-panel`}
                className={`eq-pill ${active ? 'eq-pill--active' : ''}`}
                style={{ padding: '6px 12px', fontSize: '0.78rem' }}
                onClick={() => setOverrideTab(item.id)}
              >
                {item.icon} {item.label}
              </button>
            );
          })}
        </div>

        <div
          id={`${baseId}-panel`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${tab}`}
          className="eq-stack-sm"
        >
          {tab === 'licenses' ? (
            <>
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
                    <h4 style={{ fontSize: '0.88rem', fontWeight: 700 }}>{entry.name}</h4>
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
                    style={{ fontSize: '0.78rem', color: 'var(--text-accent)', gap: 4 }}
                  >
                    {entry.linkLabel?.[locale] ?? entry.name}
                    <ExternalLink size={12} aria-hidden="true" />
                  </a>
                </div>
              ))}
            </>
          ) : (
            <>
              <div className="eq-row-between" style={{ flexWrap: 'wrap', gap: 6 }}>
                <span className="eq-badge eq-badge--forest">
                  {es ? 'Vigente desde' : 'Effective'}: {activeDoc.effectiveDate}
                </span>
                <a
                  href={standaloneHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="eq-row"
                  style={{ fontSize: '0.78rem', color: 'var(--text-accent)', gap: 4 }}
                >
                  {es ? 'Abrir página pública' : 'Open standalone page'}
                  <ExternalLink size={12} aria-hidden="true" />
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
                  <h4 style={{ fontSize: '0.9rem', fontWeight: 700 }}>{sec.heading}</h4>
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
            </>
          )}
        </div>
      </div>
    </Modal>
  );
};
