import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  HardDrive,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  detectDeviceAiCapabilities,
  getAllModelInstallStates,
  installLocalModelFromFile,
  isModelCompatibleWithDevice,
  LOCAL_MODEL_CATALOG,
  subscribeLocalModelChanges,
  uninstallLocalModel,
  type DeviceAiCapabilities,
  type LocalModelDescriptor,
  type LocalModelPackId,
  type ModelInstallState,
} from '../core/ai/LocalModelManager';
import {
  DEFAULT_MAX_EDGE_SUMMARIES_PER_DAY,
  workersAiCoachProvider,
  type EdgeCoachQuotaState,
} from '../core/ai/WorkersAiCoachProvider';
import { t, tf } from '../core/i18n/translations';
import { useApp } from '../state/AppContext';

function formatMegabytes(bytes: number): number {
  return Math.max(1, Math.round(bytes / (1024 * 1024)));
}

export const LocalModelsPanel: React.FC = () => {
  const {
    user,
    cloudUser,
    setMaiaPriorEnabled,
    setWebGpuLlmEnabled,
    setKokoroTtsEnabled,
    setWorkersAiSummaryEnabled,
    pushToast,
  } = useApp();

  const [capabilities, setCapabilities] = useState<DeviceAiCapabilities | null>(null);
  const [installStates, setInstallStates] = useState<
    Partial<Record<LocalModelPackId, ModelInstallState>>
  >({});
  const [busyPackId, setBusyPackId] = useState<LocalModelPackId | null>(null);
  const [quotaState, setQuotaState] = useState<EdgeCoachQuotaState>(() =>
    workersAiCoachProvider.getQuotaState(),
  );

  const fileInputRefs = useRef<Partial<Record<LocalModelPackId, HTMLInputElement | null>>>({});

  const refreshStates = useCallback(async () => {
    try {
      const states = await getAllModelInstallStates();
      setInstallStates(states);
    } catch {
      // Keep previous states if storage inspection fails
    }
    setQuotaState(workersAiCoachProvider.getQuotaState());
  }, []);

  useEffect(() => {
    let active = true;
    void detectDeviceAiCapabilities()
      .then((caps) => {
        if (active) setCapabilities(caps);
      })
      .catch(() => {
        // Fallback: capability badges remain omitted
      });
    void getAllModelInstallStates()
      .then((states) => {
        if (active) setInstallStates(states);
      })
      .catch(() => {
        // Ignore initial storage read failure
      });
    const unsub = subscribeLocalModelChanges(() => {
      void refreshStates();
    });
    return () => {
      active = false;
      unsub();
    };
  }, [refreshStates]);

  const handleImportFile = async (
    pack: LocalModelDescriptor,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBusyPackId(pack.id);
    try {
      await installLocalModelFromFile(pack.id, file);
      await refreshStates();
      pushToast(tf(user.locale, 'modelsInstalledToast', { name: pack.name }), 'xp');
    } catch {
      pushToast(t(user.locale, 'modelsImportErrorToast'), 'error');
    } finally {
      setBusyPackId(null);
    }
  };

  const handleUninstall = async (pack: LocalModelDescriptor) => {
    setBusyPackId(pack.id);
    try {
      await uninstallLocalModel(pack.id);
      await refreshStates();
      pushToast(tf(user.locale, 'modelsUninstalledToast', { name: pack.name }), 'info');
    } finally {
      setBusyPackId(null);
    }
  };

  const remainingEdgeToday =
    quotaState.remainingToday ?? DEFAULT_MAX_EDGE_SUMMARIES_PER_DAY;
  const freeStorageMb =
    capabilities?.storageAvailableBytes != null
      ? Math.max(0, Math.round(capabilities.storageAvailableBytes / (1024 * 1024)))
      : null;

  return (
    <div className="eq-card eq-card--subtle eq-stack" style={{ gap: 14 }}>
      <div className="eq-row-between" style={{ gap: 10, flexWrap: 'wrap' }}>
        <div className="eq-row" style={{ gap: 8 }}>
          <Cpu size={17} color="var(--text-accent)" aria-hidden="true" />
          <div className="eq-display-kicker">{t(user.locale, 'modelsTitle')}</div>
        </div>
        <span className="eq-badge eq-badge--forest">
          <ShieldCheck size={12} aria-hidden="true" />
          {t(user.locale, 'modelsEdgeSummaryZeroTraining')}
        </span>
      </div>

      <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
        {t(user.locale, 'modelsSubtitle')}
      </p>

      {/* Device Capability Badges */}
      {capabilities && (
        <div className="eq-stack-sm" style={{ gap: 6 }}>
          <span className="eq-display-kicker">
            {t(user.locale, 'modelsCapabilitiesTitle')}
          </span>
          <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span
              className={`eq-badge ${
                capabilities.hasWebGpu && capabilities.webGpuAdapterAvailable
                  ? 'eq-badge--forest'
                  : 'eq-badge--gold'
              }`}
            >
              {capabilities.hasWebGpu && capabilities.webGpuAdapterAvailable
                ? t(user.locale, 'modelsCapWebGpuReady')
                : t(user.locale, 'modelsCapWebGpuMissing')}
            </span>

            <span className="eq-badge eq-badge--forest eq-mono">
              {capabilities.deviceMemoryGb != null
                ? tf(user.locale, 'modelsCapRam', { gb: capabilities.deviceMemoryGb })
                : t(user.locale, 'modelsCapRamUnknown')}
            </span>

            {freeStorageMb !== null && (
              <span className="eq-badge eq-badge--forest eq-mono">
                <HardDrive size={12} aria-hidden="true" />
                {tf(user.locale, 'modelsCapStorageFree', { mb: freeStorageMb })}
              </span>
            )}

            <span
              className={`eq-badge ${
                capabilities.isMobileSafari ? 'eq-badge--coral' : 'eq-badge--forest'
              }`}
            >
              {capabilities.isMobileSafari ? (
                <AlertTriangle size={12} aria-hidden="true" />
              ) : (
                <CheckCircle2 size={12} aria-hidden="true" />
              )}
              {capabilities.isMobileSafari
                ? t(user.locale, 'modelsCapMobileSafariGuard')
                : t(user.locale, 'modelsCapDesktopSafe')}
            </span>
          </div>
        </div>
      )}

      {/* Opt-In Feature Switches */}
      <div className="eq-grid-2" style={{ gap: 10 }}>
        <div className="eq-model-card eq-stack-sm" style={{ gap: 4 }}>
          <label className="eq-switch">
            <input
              type="checkbox"
              role="switch"
              checked={Boolean(user.maiaPriorEnabled)}
              onChange={(e) => setMaiaPriorEnabled(e.target.checked)}
            />
            <span className="eq-switch-track" aria-hidden="true" />
            <span>{t(user.locale, 'modelsMaiaToggleLabel')}</span>
          </label>
          <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
            {t(user.locale, 'modelsMaiaToggleDesc')}
          </span>
        </div>

        <div className="eq-model-card eq-stack-sm" style={{ gap: 4 }}>
          <label className="eq-switch">
            <input
              type="checkbox"
              role="switch"
              checked={Boolean(user.webGpuLlmEnabled)}
              onChange={(e) => setWebGpuLlmEnabled(e.target.checked)}
            />
            <span className="eq-switch-track" aria-hidden="true" />
            <span>{t(user.locale, 'modelsWebGpuToggleLabel')}</span>
          </label>
          <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
            {t(user.locale, 'modelsWebGpuToggleDesc')}
          </span>
        </div>

        <div className="eq-model-card eq-stack-sm" style={{ gap: 4 }}>
          <label className="eq-switch">
            <input
              type="checkbox"
              role="switch"
              checked={Boolean(user.kokoroTtsEnabled)}
              onChange={(e) => setKokoroTtsEnabled(e.target.checked)}
            />
            <span className="eq-switch-track" aria-hidden="true" />
            <span>{t(user.locale, 'modelsKokoroToggleLabel')}</span>
          </label>
          <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
            {t(user.locale, 'modelsKokoroToggleDesc')}
          </span>
        </div>

        {/* Tier 3 Workers AI Post-Game Summary Switch */}
        <div className="eq-model-card eq-stack-sm" style={{ gap: 6 }}>
          <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span className="eq-row" style={{ gap: 6 }}>
              <Sparkles size={14} color="var(--text-gold)" aria-hidden="true" />
              <strong style={{ fontSize: '0.84rem', color: 'var(--text-primary)' }}>
                {t(user.locale, 'modelsEdgeSummaryTitle')}
              </strong>
            </span>
            <span className="eq-badge eq-badge--gold eq-mono">
              {tf(user.locale, 'modelsEdgeSummaryRemaining', {
                count: remainingEdgeToday,
              })}
            </span>
          </div>

          <label className={`eq-switch ${!cloudUser ? 'eq-switch--disabled' : ''}`}>
            <input
              type="checkbox"
              role="switch"
              disabled={!cloudUser}
              checked={Boolean(cloudUser && user.workersAiSummaryEnabled)}
              onChange={(e) => setWorkersAiSummaryEnabled(e.target.checked)}
            />
            <span className="eq-switch-track" aria-hidden="true" />
            <span>{t(user.locale, 'modelsEdgeSummaryToggleLabel')}</span>
          </label>

          <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
            {cloudUser
              ? t(user.locale, 'modelsEdgeSummaryDesc')
              : t(user.locale, 'modelsEdgeSummarySignInRequired')}
          </span>
        </div>
      </div>

      {/* Catalog of Local Neural Model Packs */}
      <div className="eq-models-grid">
        {LOCAL_MODEL_CATALOG.map((pack) => {
          const st = installStates[pack.id];
          const isInstalled = Boolean(st?.installed);
          const isBusy = busyPackId === pack.id || st?.status === 'installing';
          const compat = capabilities
            ? isModelCompatibleWithDevice(pack, capabilities)
            : { compatible: true };

          const compatLabel = compat.compatible
            ? t(user.locale, 'modelsCompatible')
            : compat.reason === 'mobile_safari_oom'
              ? t(user.locale, 'modelsIncompatibleMobileSafari')
              : compat.reason === 'low_memory'
                ? tf(user.locale, 'modelsIncompatibleLowMemory', { gb: pack.minMemoryGb })
                : t(user.locale, 'modelsIncompatibleNoWebGpu');

          return (
            <div key={pack.id} className="eq-model-card eq-stack-sm" style={{ gap: 8 }}>
              <div className="eq-row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                  {pack.name}
                </strong>
                <span
                  className={`eq-badge ${isInstalled ? 'eq-badge--forest' : 'eq-badge--gold'}`}
                >
                  {isInstalled
                    ? t(user.locale, 'modelsInstalled')
                    : t(user.locale, 'modelsNotInstalled')}
                </span>
              </div>

              <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                {pack.description[user.locale]}
              </p>

              <div className="eq-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <span className="eq-badge eq-badge--forest">
                  {tf(user.locale, 'modelsLicenseLabel', { license: pack.license })}
                </span>
                <span className="eq-badge eq-badge--gold eq-mono">
                  {isInstalled && st?.record
                    ? tf(user.locale, 'modelsInstalledSize', {
                        mb: formatMegabytes(st.record.sizeBytes),
                      })
                    : tf(user.locale, 'modelsSizeApprox', { mb: pack.approximateSizeMb })}
                </span>
                <span
                  style={{
                    fontSize: '0.74rem',
                    fontWeight: 600,
                    color: compat.compatible ? 'var(--text-accent)' : 'var(--text-warning)',
                  }}
                >
                  {compatLabel}
                </span>
              </div>

              <div className="eq-row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
                <button
                  type="button"
                  className="eq-btn eq-btn--outline eq-btn--sm"
                  disabled={isBusy}
                  onClick={() => fileInputRefs.current[pack.id]?.click()}
                >
                  <Upload size={14} aria-hidden="true" />
                  {isBusy
                    ? t(user.locale, 'modelsImporting')
                    : t(user.locale, 'modelsImportFile')}
                </button>
                <input
                  ref={(el) => {
                    fileInputRefs.current[pack.id] = el;
                  }}
                  type="file"
                  accept=".onnx,.gguf,.bin,.wasm"
                  className="eq-sr-only"
                  aria-label={`${t(user.locale, 'modelsImportFile')}: ${pack.name}`}
                  onChange={(e) => void handleImportFile(pack, e)}
                />

                {isInstalled && (
                  <button
                    type="button"
                    className="eq-btn eq-btn--danger eq-btn--sm"
                    disabled={isBusy}
                    onClick={() => void handleUninstall(pack)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    {t(user.locale, 'modelsUninstall')}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
