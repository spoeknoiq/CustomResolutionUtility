import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ClipboardPaste,
  Copy,
  Download,
  MonitorCog,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ClipboardData,
  DetailedResolution,
  DisplayProperties,
  DriverInfo,
  ExtensionBlock,
  Monitor,
  MonitorData,
  StandardResolution,
} from '../types';
import {
  MAX_EXTENSION_BLOCKS,
  canAddDetailed,
  canAddStandard,
  cloneData,
  extensionSlotsLeft,
  fitData,
  maxDetailedResolutions,
  maxStandardResolutions,
  pickData,
  standardLabel,
} from '../lib/slots';
import { detailedLabel } from '../lib/timing';
import { extensionSummaryBody } from '../lib/format';
import { EXIT_DURATION_MS } from '../lib/exit';
import { newId } from '../lib/id';
import { realApi } from '../lib/realApi';
import { loadRealData, type RealRuntime } from '../lib/realLoad';
import { applyRealChanges, draftFromMonitor } from '../lib/realApply';
import type { ParsedImport, ParseResult } from '../lib/import';
import { parseEdid } from '../lib/edid';
import {
  buildExport,
  describeExtensionBlock,
  importIntoDraft,
  parseEdidFile,
  readLists,
  toDisplayProperties,
} from '../lib/display';
import { TitleBar } from '../components/TitleBar';
import { MonitorSelector } from '../components/MonitorSelector';
import { StandardCatalog, type StandardCatalogItem } from '../components/StandardCatalog';
import { DetailedPanel, ExtensionPanel, StandardPanel } from '../components/panels';
import { DetailedResolutionModal } from '../components/DetailedResolutionModal';
import { StandardResolutionModal } from '../components/StandardResolutionModal';
import { ExtensionBlockModal } from '../components/ExtensionBlockModal';
import { PropertiesModal } from '../components/PropertiesModal';
import { ExportModal } from '../components/ExportModal';
import { ImportModal } from '../components/ImportModal';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ApplyModeModal } from '../components/ApplyModeModal';
import { RestartDriverModal } from '../components/RestartDriverModal';
import { ToastStack, type ToastItem, type ToastKind } from '../components/Toast';

interface AppState {
  saved: Monitor[];
  draft: Monitor[];
}

interface Selection {
  detailedId: string | null;
  standardId: string | null;
  extensionId: string | null;
}

type ModalState =
  | { type: 'detailed'; id: string | null }
  | { type: 'standard'; id: string | null }
  | { type: 'extension'; id: string | null }
  | { type: 'properties' }
  | { type: 'export' }
  | { type: 'import' }
  | null;

interface ConfirmState {
  title: string;
  message: ReactNode;
  confirmLabel: string;
  tone: 'danger' | 'warning';
  action: () => void;
}

const noSelection = (): Selection => ({ detailedId: null, standardId: null, extensionId: null });

function monitorData(m: Pick<Monitor, 'detailed' | 'standards' | 'extensionBlocks' | 'properties' | 'established'>): MonitorData {
  return pickData(m);
}

function sameMonitorData(a: Monitor, b: Monitor): boolean {
  return JSON.stringify(monitorData(a)) === JSON.stringify(monitorData(b));
}

function snapshot(list: Monitor[]): string {
  return JSON.stringify(list.map((m) => monitorData(m)));
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function errorText(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  return String((error as { message?: unknown })?.message ?? error);
}

function parseRealEdid(bytes: Uint8Array, sourceLabel: string | null): ParseResult {
  const parsedFile = parseEdidFile(bytes);
  if (!parsedFile.ok || !parsedFile.blocks || parsedFile.blocks.length === 0) {
    return { ok: false, error: parsedFile.error ?? 'No 128-byte EDID found.' };
  }
  const blocks = parsedFile.blocks;
  const data = new Array<number>(1024).fill(0);
  for (let b = 0; b < blocks.length && b < 8; b++) {
    for (let i = 0; i < 128; i++) data[b * 128 + i] = blocks[b][i] & 0xff;
  }
  let properties: ParsedImport['data']['properties'];
  try {
    properties = parseEdid(blocks).properties;
  } catch (err) {
    return { ok: false, error: errorText(err) };
  }
  const lists = readLists(data);
  const extensionBlocks = lists.extensions.map((raw) => describeExtensionBlock(raw));
  return {
    ok: true,
    value: {
      sourceLabel,
      data: {
        detailed: lists.detailed,
        standards: lists.standards,
        established: lists.established,
        extensionBlocks,
        properties,
      },
      detailedCount: lists.detailed.length,
      standardCount: lists.standards.length,
      extensionCount: extensionBlocks.length,
      blocks,
      binary: parsedFile.binary,
    },
  };
}

function RealUi({
  initial,
  initialRuntime,
  driver,
}: {
  initial: Monitor[];
  initialRuntime: RealRuntime;
  driver: DriverInfo;
}) {
  const [state, setState] = useState<AppState>(() => ({ saved: initial, draft: cloneData(initial) }));
  const { saved, draft } = state;

  const runtimeRef = useRef<RealRuntime>(initialRuntime);
  const deletedRef = useRef<Set<string>>(new Set());
  const [applying, setApplying] = useState(false);

  const [selectedMonitorId, setSelectedMonitorId] = useState<string>(() => initial.find((m) => m.active)?.id ?? initial[0]?.id ?? '');
  const monitor = draft.find((m) => m.id === selectedMonitorId) ?? draft[0];
  const savedMonitor = saved.find((m) => m.id === monitor.id);

  const [selection, setSelection] = useState<Selection>(noSelection);
  const [modal, setModal] = useState<ModalState>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [applyChoiceOpen, setApplyChoiceOpen] = useState(false);
  const [restartOpen, setRestartOpen] = useState(false);
  const [monitorMenuOpen, setMonitorMenuOpen] = useState(false);
  const [clipboard, setClipboard] = useState<ClipboardData | null>(null);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastTimers = useRef<Record<string, number>>({});

  const removeToast = useCallback((id: string) => {
    setToasts((previous) => previous.filter((toast) => toast.id !== id));
  }, []);

  const dismissToast = useCallback(
    (id: string) => {
      setToasts((previous) => previous.map((toast) => (toast.id === id ? { ...toast, leaving: true } : toast)));
      window.setTimeout(() => removeToast(id), EXIT_DURATION_MS);
    },
    [removeToast],
  );

  const notify = useCallback((kind: ToastKind, title: string, message?: string) => {
    const id = newId('toast');
    const timer = window.setTimeout(() => {
      setToasts((previous) => previous.map((toast) => (toast.id === id ? { ...toast, leaving: true } : toast)));
      window.setTimeout(() => {
        removeToast(id);
      }, EXIT_DURATION_MS);
    }, 4800);
    toastTimers.current[id] = timer;
    setToasts((previous) => [...previous.slice(-3), { id, kind, title, message }]);
  }, [removeToast]);

  useEffect(
    () => () => {
      for (const timer of Object.values(toastTimers.current)) window.clearTimeout(timer);
    },
    [],
  );

  const appliedModeRef = useRef<'temporary' | 'permanent' | undefined>(undefined);

  const reloadRegistry = useCallback(async () => {
    const raws = await realApi.loadMonitors();
    const loaded = loadRealData(raws, appliedModeRef.current);
    runtimeRef.current = loaded.runtime;
    deletedRef.current = new Set();
    setState({ saved: loaded.monitors, draft: cloneData(loaded.monitors) });
    setSelectedMonitorId((previous) =>
      loaded.monitors.some((m) => m.id === previous)
        ? previous
        : loaded.monitors.find((m) => m.active)?.id ?? loaded.monitors[0]?.id ?? '',
    );
    setSelection(noSelection());
  }, []);

  const dirty = useMemo(
    () => deletedRef.current.size > 0 || snapshot(draft) !== snapshot(saved),
    [draft, saved],
  );
  const currentDirty = deletedRef.current.has(monitor.id) || (savedMonitor ? !sameMonitorData(monitor, savedMonitor) : true);
  const overrideCount = useMemo(() => saved.filter((m) => m.hasOverride).length, [saved]);
  const activeMonitorCount = useMemo(() => saved.filter((m) => m.active).length, [saved]);
  const canDeleteOverride = true;
  const canResetMonitor = useMemo(
    () => deletedRef.current.has(monitor.id) || JSON.stringify(pickData(monitor)) !== JSON.stringify(monitor.factory),
    [monitor],
  );

  const replaceDraftMonitor = (id: string, updater: (m: Monitor) => Monitor) => {
    setState((previous) => ({
      ...previous,
      draft: previous.draft.map((m) => (m.id === id ? updater(m) : m)),
    }));
  };

  const updateMonitor = (id: string, updater: (m: Monitor) => Monitor) => {
    deletedRef.current.delete(id);
    replaceDraftMonitor(id, updater);
  };

  const selectMonitor = (id: string) => {
    setSelectedMonitorId(id);
    setMonitorMenuOpen(false);
    setSelection(noSelection());
  };

  const copyConfig = () => {
    setClipboard({
      sourceId: monitor.id,
      detailed: cloneData(monitor.detailed),
      standards: cloneData(monitor.standards),
      extensionBlocks: cloneData(monitor.extensionBlocks),
      established: cloneData(monitor.established ?? []),
      includes: {
        name: monitor.properties.includeName,
        serial: monitor.properties.includeSerial,
        rangeLimits: monitor.properties.rangeLimits.include,
      },
    });
    notify(
      'info',
      'Configuration copied',
      `${monitor.label} · ${plural(monitor.detailed.length, 'detailed')}, ${plural(monitor.standards.length, 'standard')}, ${plural(monitor.extensionBlocks.length, 'extension block')}`,
    );
  };

  const pasteConfig = () => {
    if (!clipboard) return;
    const sourceLabel = draft.find((m) => m.id === clipboard.sourceId)?.label ?? 'another monitor';
    const detailed = cloneData(clipboard.detailed).slice(0, 4);
    const maxStd = maxStandardResolutions(detailed.length);
    let standards = cloneData(clipboard.standards).slice(0, maxStd);
    let finalDetailed = detailed.slice(0, Math.max(0, maxDetailedResolutions(standards.length)));
    standards = standards.slice(0, maxStandardResolutions(finalDetailed.length));
    finalDetailed = finalDetailed.slice(0, Math.max(0, maxDetailedResolutions(standards.length)));
    const extensionBlocks = cloneData(clipboard.extensionBlocks).slice(0, MAX_EXTENSION_BLOCKS);

    updateMonitor(monitor.id, (m) => ({
      ...m,
      detailed: finalDetailed,
      standards,
      extensionBlocks,
      ...(clipboard.established && clipboard.established.length === 11
        ? { established: cloneData(clipboard.established) }
        : {}),
      properties: {
        ...m.properties,
        includeName: clipboard.includes.name,
        includeSerial: clipboard.includes.serial,
        rangeLimits: { ...m.properties.rangeLimits, include: clipboard.includes.rangeLimits },
      },
    }));
    setSelection(noSelection());
    notify('success', 'Configuration pasted', `From ${sourceLabel} to ${monitor.label}.`);
  };

  const askDeleteOverride = () => {
    if (!canDeleteOverride) return;
    setConfirm({
      title: 'Delete this monitor override?',
      message: (
        <>
          The custom configuration of <b>{monitor.label}</b> will be discarded and replaced with the monitor&apos;s
          factory defaults. You can still cancel with <b>Cancel</b> before saving.
        </>
      ),
      confirmLabel: 'Delete override',
      tone: 'danger',
      action: () => {
        const factory = cloneData(monitor.factory);
        deletedRef.current.add(monitor.id);
        replaceDraftMonitor(monitor.id, (m) => ({
          ...m,
          detailed: factory.detailed,
          standards: factory.standards,
          extensionBlocks: factory.extensionBlocks,
          ...(factory.established ? { established: cloneData(factory.established) } : {}),
          properties: factory.properties,
          overrideMode: undefined,
        }));
        setSelection(noSelection());
        notify('info', 'Override deleted', `${monitor.label} · factory configuration restored.`);
      },
    });
  };

  const resetMonitor = () => {
    if (!canResetMonitor) return;
    const factory = cloneData(monitor.factory);
    deletedRef.current.add(monitor.id);
    replaceDraftMonitor(monitor.id, (m) => ({
      ...m,
      detailed: factory.detailed,
      standards: factory.standards,
      extensionBlocks: factory.extensionBlocks,
      ...(factory.established ? { established: cloneData(factory.established) } : {}),
      properties: factory.properties,
      overrideMode: undefined,
    }));
    setSelection(noSelection());
    notify('info', 'Monitor reset', `${monitor.label} · factory configuration restored.`);
  };

  const openAddDetailed = () => {
    const check = canAddDetailed(monitor);
    if (!check.ok) {
      notify('warning', 'Slot unavailable', check.reason);
      return;
    }
    setModal({ type: 'detailed', id: null });
  };

  const openEditDetailed = (id?: string) => {
    const target = monitor.detailed.find((item) => item.id === (id ?? selection.detailedId));
    if (!target) return;
    setModal({ type: 'detailed', id: target.id });
  };

  const saveDetailed = (resolution: DetailedResolution) => {
    const exists = monitor.detailed.some((item) => item.id === resolution.id);
    if (exists) {
      updateMonitor(monitor.id, (m) => ({
        ...m,
        detailed: m.detailed.map((item) => (item.id === resolution.id ? resolution : item)),
      }));
      notify('success', 'Detailed resolution updated', detailedLabel(resolution));
    } else {
      const check = canAddDetailed(monitor);
      if (!check.ok) {
        notify('warning', 'Slot unavailable', check.reason);
        setModal(null);
        return;
      }
      updateMonitor(monitor.id, (m) => ({ ...m, detailed: [...m.detailed, resolution] }));
      notify('success', 'Detailed resolution added', detailedLabel(resolution));
    }
    setSelection((previous) => ({ ...previous, detailedId: resolution.id }));
    setModal(null);
  };

  const deleteDetailed = () => {
    const target = monitor.detailed.find((item) => item.id === selection.detailedId);
    if (!target) return;
    updateMonitor(monitor.id, (m) => ({ ...m, detailed: m.detailed.filter((item) => item.id !== target.id) }));
    setSelection((previous) => ({ ...previous, detailedId: null }));
    notify('info', 'Detailed resolution deleted', detailedLabel(target));
  };

  const askClearDetailed = () => {
    const count = monitor.detailed.length;
    if (count === 0) return;
    setConfirm({
      title: 'Delete all detailed resolutions?',
      message: (
        <>
          The <b>{plural(count, 'detailed resolution')}</b> of <b>{monitor.label}</b> will be removed from the current
          configuration. You can still cancel before saving.
        </>
      ),
      confirmLabel: 'Delete all',
      tone: 'danger',
      action: () => {
        updateMonitor(monitor.id, (m) => ({ ...m, detailed: [] }));
        setSelection((previous) => ({ ...previous, detailedId: null }));
        notify('info', 'Detailed resolutions deleted', `${plural(count, 'entry', 'entries')} removed.`);
      },
    });
  };

  const resetDetailed = () => {
    updateMonitor(monitor.id, (m) => ({
      ...m,
      detailed: cloneData(m.loaded.detailed).slice(0, maxDetailedResolutions(m.standards.length)),
    }));
    setSelection((previous) => ({ ...previous, detailedId: null }));
    notify('success', 'Detailed resolutions reset', 'List restored from the last load.');
  };

  const moveDetailed = (direction: -1 | 1) => {
    const list = [...monitor.detailed];
    const index = list.findIndex((item) => item.id === selection.detailedId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
    updateMonitor(monitor.id, (m) => ({ ...m, detailed: list }));
  };

  const addStandardFromCatalog = (item: StandardCatalogItem) => {
    const check = canAddStandard(monitor);
    if (!check.ok) {
      notify('warning', 'Slot unavailable', check.reason);
      return;
    }
    if (
      monitor.standards.some(
        (s) => s.width === item.width && s.height === item.height && s.refreshRate === item.refreshRate,
      )
    ) {
      notify(
        'info',
        'Already present',
        `${item.width} × ${item.height} @ ${item.refreshRate} Hz is already in the standard resolutions list.`,
      );
      return;
    }
    const created: StandardResolution = {
      id: newId('s'),
      width: item.width,
      height: item.height,
      aspect: item.aspect,
      refreshRate: item.refreshRate,
    };
    updateMonitor(monitor.id, (m) => ({ ...m, standards: [...m.standards, created] }));
    setSelection((previous) => ({ ...previous, standardId: created.id }));
    notify('success', 'Standard resolution added', standardLabel(created));
  };

  const openAddStandard = () => {
    const check = canAddStandard(monitor);
    if (!check.ok) {
      notify('warning', 'Slot unavailable', check.reason);
      return;
    }
    setModal({ type: 'standard', id: null });
  };

  const openEditStandard = (id?: string) => {
    const target = monitor.standards.find((item) => item.id === (id ?? selection.standardId));
    if (!target) return;
    setModal({ type: 'standard', id: target.id });
  };

  const saveStandard = (standard: StandardResolution) => {
    const exists = monitor.standards.some((item) => item.id === standard.id);
    if (exists) {
      updateMonitor(monitor.id, (m) => ({
        ...m,
        standards: m.standards.map((item) => (item.id === standard.id ? standard : item)),
      }));
      notify('success', 'Standard resolution updated', standardLabel(standard));
    } else {
      const check = canAddStandard(monitor);
      if (!check.ok) {
        notify('warning', 'Slot unavailable', check.reason);
        setModal(null);
        return;
      }
      updateMonitor(monitor.id, (m) => ({ ...m, standards: [...m.standards, standard] }));
      notify('success', 'Standard resolution added', standardLabel(standard));
    }
    setSelection((previous) => ({ ...previous, standardId: standard.id }));
    setModal(null);
  };

  const deleteStandard = () => {
    const target = monitor.standards.find((item) => item.id === selection.standardId);
    if (!target) return;
    updateMonitor(monitor.id, (m) => ({ ...m, standards: m.standards.filter((item) => item.id !== target.id) }));
    setSelection((previous) => ({ ...previous, standardId: null }));
    notify('info', 'Standard resolution deleted', standardLabel(target));
  };

  const askClearStandard = () => {
    const count = monitor.standards.length;
    if (count === 0) return;
    setConfirm({
      title: 'Delete all standard resolutions?',
      message: (
        <>
          The <b>{plural(count, 'standard resolution')}</b> of <b>{monitor.label}</b> will be removed from the current
          configuration. Detailed resolutions are not affected.
        </>
      ),
      confirmLabel: 'Delete all',
      tone: 'danger',
      action: () => {
        updateMonitor(monitor.id, (m) => ({ ...m, standards: [] }));
        setSelection((previous) => ({ ...previous, standardId: null }));
        notify('info', 'Standard resolutions deleted', `${plural(count, 'entry', 'entries')} removed.`);
      },
    });
  };

  const resetStandard = () => {
    updateMonitor(monitor.id, (m) => ({
      ...m,
      standards: cloneData(m.loaded.standards).slice(0, maxStandardResolutions(m.detailed.length)),
    }));
    setSelection((previous) => ({ ...previous, standardId: null }));
    notify('success', 'Standard resolutions reset', 'List restored from the last load.');
  };

  const moveStandard = (direction: -1 | 1) => {
    const list = [...monitor.standards];
    const index = list.findIndex((item) => item.id === selection.standardId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
    updateMonitor(monitor.id, (m) => ({ ...m, standards: list }));
  };

  const openAddExtension = () => {
    notify(
      'info',
      'Extension blocks are read-only',
      'Existing EDID extension blocks are fetched from the registry and preserved byte-for-byte. Adding or editing blocks is not available in real mode yet.',
    );
  };

  const openEditExtension = (id?: string) => {
    const target = monitor.extensionBlocks.find((item) => item.id === (id ?? selection.extensionId));
    if (!target) return;
    if (target.raw) {
      notify(
        'info',
        'Extension block preserved',
        `${target.name} · ${extensionSummaryBody(target)} is read from the monitor EDID and kept byte-for-byte. Editing extension blocks is not available in real mode yet.`,
      );
      return;
    }
    setModal({ type: 'extension', id: target.id });
  };

  const saveExtension = (block: ExtensionBlock) => {
    const exists = monitor.extensionBlocks.some((item) => item.id === block.id);
    if (!exists && extensionSlotsLeft(monitor.extensionBlocks) === 0) {
      notify('warning', 'Slot unavailable', 'All extension block slots are in use.');
      setModal(null);
      return;
    }
    updateMonitor(monitor.id, (m) => {
      const existing = exists ? m.extensionBlocks.find((item) => item.id === block.id) : null;
      const stored = existing?.raw && block.raw?.length !== 128 ? { ...block, raw: existing.raw.slice() } : block;
      let list = exists
        ? m.extensionBlocks.map((item) => (item.id === stored.id ? stored : item))
        : [...m.extensionBlocks, stored];
      if (block.kind === 'vtb-ext') {
        const vtb = list.find((item) => item.id === block.id);
        if (vtb) list = [...list.filter((item) => item.id !== block.id), vtb];
      }
      return { ...m, extensionBlocks: list.slice(0, MAX_EXTENSION_BLOCKS) };
    });
    setSelection((previous) => ({ ...previous, extensionId: block.id }));
    setModal(null);
    notify(
      'success',
      exists ? 'Extension block updated' : 'Extension block added',
      `${block.name} · ${plural(block.dataBlocks.length, 'data block')}`,
    );
  };

  const deleteExtension = () => {
    const target = monitor.extensionBlocks.find((item) => item.id === selection.extensionId);
    if (!target) return;
    updateMonitor(monitor.id, (m) => ({
      ...m,
      extensionBlocks: m.extensionBlocks.filter((item) => item.id !== target.id),
    }));
    setSelection((previous) => ({ ...previous, extensionId: null }));
    notify('info', 'Extension block deleted', target.name);
  };

  const askClearExtension = () => {
    const count = monitor.extensionBlocks.length;
    if (count === 0) return;
    setConfirm({
      title: 'Delete all extension blocks?',
      message: (
        <>
          The <b>{plural(count, 'extension block')}</b> of <b>{monitor.label}</b> will be removed: HDMI support, HDR,
          audio, FreeSync and CTA resolutions will no longer be advertised.
        </>
      ),
      confirmLabel: 'Delete all',
      tone: 'danger',
      action: () => {
        updateMonitor(monitor.id, (m) => ({ ...m, extensionBlocks: [] }));
        setSelection((previous) => ({ ...previous, extensionId: null }));
        notify('info', 'Extension blocks deleted', `${plural(count, 'block')} removed.`);
      },
    });
  };

  const resetExtension = () => {
    updateMonitor(monitor.id, (m) => ({
      ...m,
      extensionBlocks: cloneData(m.loaded.extensionBlocks).slice(0, MAX_EXTENSION_BLOCKS),
    }));
    setSelection((previous) => ({ ...previous, extensionId: null }));
    notify('success', 'Extension blocks reset', 'List restored from the last load.');
  };

  const moveExtension = (direction: -1 | 1) => {
    const list = [...monitor.extensionBlocks];
    const index = list.findIndex((item) => item.id === selection.extensionId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
    const vtbIndex = list.findIndex((item) => item.kind === 'vtb-ext');
    if (vtbIndex >= 0 && vtbIndex !== list.length - 1) {
      notify('warning', 'Invalid order', 'The VTB-EXT block must always remain the last extension block.');
      return;
    }
    updateMonitor(monitor.id, (m) => ({ ...m, extensionBlocks: list }));
  };

  const saveProperties = (properties: DisplayProperties) => {
    updateMonitor(monitor.id, (m) => ({ ...m, properties }));
    setModal(null);
    notify('success', 'Display properties saved', `Device ID ${properties.deviceId} · ${properties.name}`);
  };

  const handleImportReplaceRaw = (monitorId: string, blocks: number[][]) => {
    const state = runtimeRef.current.states[monitorId];
    const target = draft.find((m) => m.id === monitorId);
    if (!state || !target) return;
    const currentDraft = draftFromMonitor(state, target);
    const result = importIntoDraft(state, currentDraft, blocks, true);
    if (result.error || !result.draft) {
      notify('error', 'Import failed', result.error ?? 'Unable to import this EDID.');
      return;
    }
    const next = result.draft;
    const properties = toDisplayProperties(next.properties);
    properties.deviceId = state.displayId.toUpperCase();
    updateMonitor(monitorId, (m) => ({
      ...m,
      detailed: next.detailed,
      standards: next.standards,
      extensionBlocks: next.extensionBlocks,
      properties,
      established: cloneData(next.established),
    }));
    setSelection(noSelection());
    notify(
      'success',
      'Configuration imported',
      `${target.label} · ${plural(next.detailed.length, 'detailed')}, ${plural(next.standards.length, 'standard')}, ${plural(next.extensionBlocks.length, 'extension block')}`,
    );
  };

  const handleExportDownload = async (tab: 'txt' | 'inf', content: string, fileName: string) => {
    try {
      const path = await realApi.saveFileDialog(tab, fileName);
      if (!path) return;
      await realApi.writeFile(path, Array.from(new TextEncoder().encode(content)));
      notify('success', 'Export saved', path);
    } catch (err) {
      notify('error', 'Export failed', errorText(err));
    }
  };

  const handleImportAdd = (parsed: ParsedImport) => {
    const fitted = fitData(parsed.data);
    const { properties } = parsed.data;
    const baseLabel = `${properties.deviceId} - ${properties.name}`;
    let label = baseLabel;
    let suffix = 2;
    while (draft.some((m) => m.label === label)) {
      label = `${baseLabel} (${suffix})`;
      suffix += 1;
    }
    const data: MonitorData = {
      detailed: fitted.detailed,
      standards: fitted.standards,
      extensionBlocks: fitted.extensionBlocks,
      properties,
      ...(parsed.data.established ? { established: cloneData(parsed.data.established) } : {}),
    };
    const created: Monitor = {
      id: newId('mon'),
      label,
      model: 'Imported monitor',
      active: false,
      hasOverride: false,
      connection: 'Import',
      gpu: driver.gpu,
      catalog: cloneData(draft[0].catalog),
      detailed: data.detailed,
      standards: data.standards,
      extensionBlocks: data.extensionBlocks,
      ...(data.established ? { established: data.established } : {}),
      properties: data.properties,
      loaded: cloneData(data),
      factory: cloneData(data),
    };
    setState((previous) => ({ ...previous, draft: [...previous.draft, created] }));
    setSelectedMonitorId(created.id);
    setSelection(noSelection());
    notify('success', 'Imported monitor added', `${label} · save with OK to keep it in the list.`);
  };

  const applyChanges = (mode: 'temporary' | 'permanent') => {
    setApplyChoiceOpen(false);
    if (applying) return;
    setApplying(true);
    const draftSnapshot = cloneData(draft);
    const deletedSnapshot = new Set(deletedRef.current);
    const currentId = monitor.id;

    void (async () => {
      try {
        const outcome = await applyRealChanges(draftSnapshot, runtimeRef.current, deletedSnapshot, mode);
        appliedModeRef.current = mode;
        runtimeRef.current = outcome.runtime;
        deletedRef.current = new Set();
        setState({ saved: outcome.monitors, draft: cloneData(outcome.monitors) });

        const current = outcome.monitors.find((m) => m.id === currentId) ?? outcome.monitors[0] ?? monitor;
        notify(
          'success',
          mode === 'temporary' ? 'Temporary overrides applied' : 'Permanent overrides applied',
          `${current.label} · ${plural(outcome.applied, 'monitor')} with an active override · ${
            mode === 'temporary' ? 'kept until Windows is reinstalled' : 'stored permanently'
          }.`,
        );

        try {
          await reloadRegistry();
        } catch (err) {
          notify('error', 'Registry reload failed', errorText(err));
        }
        setRestartOpen(true);
      } catch (err) {
        notify('error', 'Apply failed', errorText(err));
      } finally {
        setApplying(false);
      }
    })();
  };

  const cancelChanges = () => {
    deletedRef.current = new Set();
    const fallback = state.saved.find((m) => m.active)?.id ?? state.saved[0]?.id ?? '';
    setSelectedMonitorId((previous) => (state.saved.some((m) => m.id === previous) ? previous : fallback));
    setState((previous) => ({ ...previous, draft: cloneData(previous.saved) }));
    setSelection(noSelection());
    notify('info', 'Changes discarded', 'The saved configuration has been restored.');
  };

  const clipboardSourceLabel = clipboard
    ? (draft.find((m) => m.id === clipboard.sourceId)?.label ?? 'another monitor')
    : '';

  return (
    <div className="app">
      <TitleBar
        dirty={dirty}
        onUnavailable={() =>
          notify('info', 'Native window only', 'The window buttons control the Tauri window; the browser manages its own.')
        }
      />

      <div className="topbar">
        <MonitorSelector
          monitors={draft}
          selected={monitor}
          open={monitorMenuOpen}
          onOpenChange={setMonitorMenuOpen}
          onSelect={selectMonitor}
        />

        <div className="topbar__actions">
          <button type="button" className="btn btn--ghost" onClick={() => setModal({ type: 'properties' })}>
            <MonitorCog size={15} />
            <span className="btn__label">Properties</span>
          </button>
          <span className="topbar__sep" aria-hidden="true" />
          <button
            type="button"
            className="btn btn--ghost"
            onClick={copyConfig}
            title="Copy this monitor's configuration"
          >
            <Copy size={14} />
            <span className="btn__label">Copy</span>
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            onClick={pasteConfig}
            disabled={!clipboard}
            title={clipboard ? `Paste the configuration from ${clipboardSourceLabel}` : 'Clipboard empty: copy a monitor first'}
          >
            <ClipboardPaste size={14} />
            <span className="btn__label">Paste</span>
          </button>
          <button
            type="button"
            className={`btn btn--ghost btn--delete ${canDeleteOverride ? 'is-available' : ''}`}
            onClick={askDeleteOverride}
            disabled={!canDeleteOverride}
            title={
              canDeleteOverride
                ? 'Delete this override and restore factory defaults'
                : 'No override to delete for this monitor'
            }
          >
            <Trash2 size={14} />
            <span className="btn__label">Delete</span>
          </button>
        </div>
      </div>

      <main className="workspace">
        <aside className="workspace__side">
          <StandardCatalog monitor={monitor} onAdd={addStandardFromCatalog} />
        </aside>

        <section className="workspace__main">
          <DetailedPanel
            monitor={monitor}
            selectedId={selection.detailedId}
            onSelect={(id) => setSelection((previous) => ({ ...previous, detailedId: id }))}
            onAdd={openAddDetailed}
            onEdit={openEditDetailed}
            onDelete={deleteDetailed}
            onClear={askClearDetailed}
            onReset={resetDetailed}
            onMove={moveDetailed}
          />

          <StandardPanel
            monitor={monitor}
            selectedId={selection.standardId}
            onSelect={(id) => setSelection((previous) => ({ ...previous, standardId: id }))}
            onAdd={openAddStandard}
            onEdit={openEditStandard}
            onDelete={deleteStandard}
            onClear={askClearStandard}
            onReset={resetStandard}
            onMove={moveStandard}
          />

          <ExtensionPanel
            monitor={monitor}
            selectedId={selection.extensionId}
            onSelect={(id) => setSelection((previous) => ({ ...previous, extensionId: id }))}
            onAdd={openAddExtension}
            onEdit={openEditExtension}
            onDelete={deleteExtension}
            onClear={askClearExtension}
            onReset={resetExtension}
            onMove={moveExtension}
          />
        </section>
      </main>

      <footer className="bottombar">
        <div className="bottombar__inner">
          <button type="button" className="btn btn--ghost" onClick={() => setModal({ type: 'import' })}>
            <Upload size={14} />
            <span className="btn__label">Import</span>
          </button>
          <button type="button" className="btn btn--ghost" onClick={() => setModal({ type: 'export' })}>
            <Download size={14} />
            <span className="btn__label">Export</span>
          </button>
          <span className="bottombar__sep" aria-hidden="true" />
          <div className={`bottombar__status ${dirty && currentDirty ? 'is-dirty' : ''}`} title={`${driver.gpu} · driver ${driver.version}`}>
            <span className={`status-dot ${dirty ? 'status-dot--amber' : 'status-dot--green'}`} />
            <span>
              {dirty ? (
                <>
                  <b>Unsaved changes</b>
                  {currentDirty ? ` · ${monitor.label}` : ''}
                </>
              ) : (
                'All changes saved'
              )}
            </span>
          </div>
          <span className="bottombar__spacer" />
          <button
            type="button"
            className="btn btn--ghost btn--text"
            onClick={resetMonitor}
            disabled={!canResetMonitor}
            title={
              canResetMonitor
                ? 'Reset this monitor to its factory defaults'
                : 'This monitor already uses its factory configuration'
            }
          >
            <RotateCcw size={14} />
            Reset
          </button>
          <button type="button" className="btn btn--ghost btn--text" onClick={cancelChanges} disabled={!dirty || applying}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn--primary btn--ok"
            onClick={() => setApplyChoiceOpen(true)}
            disabled={!dirty || applying}
            title={applying ? 'Writing changes to the registry…' : dirty ? 'Save overrides as temporary or permanent' : 'Nothing to save'}
          >
            OK
          </button>
        </div>
      </footer>

      {modal?.type === 'detailed' && (
        <DetailedResolutionModal
          key={`detailed-${monitor.id}-${modal.id ?? 'new'}`}
          initial={modal.id ? (monitor.detailed.find((item) => item.id === modal.id) ?? null) : null}
          monitor={monitor}
          onClose={() => setModal(null)}
          onSave={saveDetailed}
        />
      )}

      {modal?.type === 'standard' && (
        <StandardResolutionModal
          key={`standard-${monitor.id}-${modal.id ?? 'new'}`}
          initial={modal.id ? (monitor.standards.find((item) => item.id === modal.id) ?? null) : null}
          monitor={monitor}
          onClose={() => setModal(null)}
          onSave={saveStandard}
        />
      )}

      {modal?.type === 'extension' && (
        <ExtensionBlockModal
          key={`extension-${monitor.id}-${modal.id ?? 'new'}`}
          initial={modal.id ? (monitor.extensionBlocks.find((item) => item.id === modal.id) ?? null) : null}
          monitorLabel={monitor.label}
          onClose={() => setModal(null)}
          onSave={saveExtension}
        />
      )}

      {modal?.type === 'properties' && (
        <PropertiesModal
          key={`properties-${monitor.id}`}
          monitor={monitor}
          real
          extRange={runtimeRef.current.states[monitor.id]?.overrideProps.extRange ?? false}
          onClose={() => setModal(null)}
          onSave={saveProperties}
        />
      )}

      {modal?.type === 'export' && (
        <ExportModal
          key={`export-${monitor.id}`}
          monitor={monitor}
          onClose={() => setModal(null)}
          onNotify={notify}
          realContent={(() => {
            const state = runtimeRef.current.states[monitor.id];
            if (!state) return { txt: '', inf: '' };
            const currentDraft = draftFromMonitor(state, monitor);
            return {
              txt: buildExport(state, currentDraft, 4).text ?? '',
              inf: buildExport(state, currentDraft, 3).text ?? '',
            };
          })()}
          onDownloadReal={(tab, content, fileName) => {
            void handleExportDownload(tab, content, fileName);
          }}
        />
      )}

      {modal?.type === 'import' && (
        <ImportModal
          key={`import-${monitor.id}`}
          monitor={monitor}
          onClose={() => setModal(null)}
          onReplace={handleImportReplaceRaw}
          onAdd={handleImportAdd}
          parse={parseRealEdid}
          sampleText={(() => {
            const state = runtimeRef.current.states[monitor.id];
            if (!state) return undefined;
            return buildExport(state, draftFromMonitor(state, monitor), 4).text ?? '';
          })()}
        />
      )}

      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          message={confirm.message}
          confirmLabel={confirm.confirmLabel}
          tone={confirm.tone}
          onClose={() => setConfirm(null)}
          onConfirm={() => {
            confirm.action();
            setConfirm(null);
          }}
        />
      )}

      {applyChoiceOpen && (
        <ApplyModeModal
          key={`apply-${monitor.id}`}
          monitorLabel={monitor.label}
          onApply={applyChanges}
          onClose={() => setApplyChoiceOpen(false)}
        />
      )}

      {restartOpen && (
        <RestartDriverModal
          monitorLabel={monitor.label}
          overrideCount={overrideCount}
          activeMonitorCount={activeMonitorCount}
          driver={driver}
          action={realApi.restartDriver}
          onClose={() => setRestartOpen(false)}
        />
      )}

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

const DRIVER_FALLBACK: DriverInfo = { vendor: 'Display', gpu: 'Display adapter', version: 'unknown' };

export default function RealApp() {
  const [loaded, setLoaded] = useState<{
    monitors: Monitor[];
    runtime: RealRuntime;
    driver: DriverInfo;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      realApi.loadMonitors(),
      realApi.loadDriverInfo().catch(() => DRIVER_FALLBACK),
    ])
      .then(([raws, driver]) => {
        if (cancelled) return;
        const data = loadRealData(raws);
        setLoaded({ ...data, driver: driver ?? DRIVER_FALLBACK });
      })
      .catch((err) => {
        if (!cancelled) setError(errorText(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) {
    return (
      <div className="app">
        <div className="real-loading real-loading--error">
          <strong>Could not load monitors</strong>
          <span>{error}</span>
        </div>
      </div>
    );
  }

  if (!loaded) {
    return (
      <div className="app">
        <div className="real-loading">
          <span>Reading monitors from the Windows registry…</span>
        </div>
      </div>
    );
  }

  if (loaded.monitors.length === 0) {
    return (
      <div className="app">
        <div className="real-loading">
          <span>No display device was found under Enum\DISPLAY.</span>
        </div>
      </div>
    );
  }

  return <RealUi initial={loaded.monitors} initialRuntime={loaded.runtime} driver={loaded.driver} />;
}
