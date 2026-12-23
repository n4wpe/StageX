import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUp,
  Check,
  Folder,
  FolderOpen,
  HardDrive,
  Loader2,
  Monitor,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  browseServerDirectories,
  pickNativeServerDirectory,
  type DirectoryBrowseResult,
  type DirectoryPickTargetKind,
} from '../../services/cs2CommandClient';
import {
  KNOWN_WINDOWS_DRIVES,
  extractWindowsDrivePrefix,
  inferWindowsPathFromPickedFolder,
  inspectDirectoryHandle,
  isRemoteCloudHost,
  pickLocalComputerFolder,
  replaceWindowsDrivePrefix,
  type LocalFolderPickResult,
} from '../../utils/localFolderPicker';
import { useTranslation } from '../../context/LanguageContext';

interface DirectoryBrowserModalProps {
  isOpen: boolean;
  targetKind: DirectoryPickTargetKind;
  initialPath: string;
  endpointUrl?: string;
  token?: string;
  onSelect: (selectedPath: string) => void;
  onClose: () => void;
}

export function DirectoryBrowserModal({
  isOpen,
  targetKind,
  initialPath,
  endpointUrl,
  token,
  onSelect,
  onClose,
}: DirectoryBrowserModalProps) {
  const { t } = useTranslation();
  const [browseData, setBrowseData] = useState<DirectoryBrowseResult | null>(null);
  const [pathInput, setPathInput] = useState(initialPath);
  const [filterText, setFilterText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isOpeningNative, setIsOpeningNative] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const [localFolder, setLocalFolder] = useState<LocalFolderPickResult | null>(null);
  const [localHandleStack, setLocalHandleStack] = useState<
    Array<{ name: string; handle: FileSystemDirectoryHandle }>
  >([]);

  const loadDirectory = useCallback(
    async (dir?: string) => {
      setIsLoading(true);
      setNotice(null);
      try {
        const res = await browseServerDirectories(dir, { endpointUrl, token });
        setBrowseData(res);
        if (res.ok) {
          setPathInput(res.currentPath);
          setFilterText('');
        } else {
          setNotice({
            kind: 'error',
            text: res.error || 'Could not browse that folder.',
          });
        }
      } finally {
        setIsLoading(false);
      }
    },
    [endpointUrl, token],
  );

  useEffect(() => {
    if (!isOpen) return;
    setPathInput(initialPath);
    void loadDirectory(initialPath);
  }, [isOpen, initialPath, loadDirectory]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const filteredDirectories = useMemo(() => {
    const dirs = browseData?.directories ?? [];
    const q = filterText.trim().toLowerCase();
    if (!q) return dirs;
    return dirs.filter((d) => d.name.toLowerCase().includes(q));
  }, [browseData?.directories, filterText]);

  const handlePickFromMyComputer = async () => {
    if (isOpeningNative) return;
    setIsOpeningNative(true);
    setNotice(null);
    try {
      const pickKind =
        targetKind === 'cs2' || targetKind === 'csgo' ? targetKind : 'generic';
      const picked = await pickLocalComputerFolder(pickKind, pathInput || initialPath);
      if (picked.cancelled) return;
      if (!picked.ok) {
        setNotice({
          kind: 'info',
          text: picked.error || 'Could not open your computer folder browser.',
        });
        return;
      }
      setLocalFolder(picked);
      setLocalHandleStack(
        picked.rootHandle ? [{ name: picked.folderName, handle: picked.rootHandle }] : [],
      );
      setPathInput(picked.suggestedPath);
      setFilterText('');
      setNotice({
        kind: 'info',
        text: `Opened "${picked.folderName}" from your computer. Confirm the drive/path below or browse subfolders.`,
      });
    } finally {
      setIsOpeningNative(false);
    }
  };

  const handleNavigateLocalStack = async (
    nextStack: Array<{ name: string; handle: FileSystemDirectoryHandle }>,
  ) => {
    const active = nextStack[nextStack.length - 1];
    if (!active || !localFolder) return;
    setIsLoading(true);
    try {
      const pickKind =
        targetKind === 'cs2' || targetKind === 'csgo' ? targetKind : 'generic';
      const { subfolders, verification } = await inspectDirectoryHandle(active.handle, pickKind);
      const relSegments = nextStack.slice(1).map((entry) => entry.name);
      const nextPath = inferWindowsPathFromPickedFolder({
        kind: pickKind,
        rootFolderName: nextStack[0].name,
        relativeSegments: relSegments,
        verification,
        existingPath: pathInput,
        driveLetter: extractWindowsDrivePrefix(pathInput),
      });
      setLocalHandleStack(nextStack);
      setLocalFolder({
        ...localFolder,
        relativeSegments: relSegments,
        suggestedPath: nextPath,
        subfolders,
        currentHandle: active.handle,
        verification,
      });
      setPathInput(nextPath);
      setFilterText('');
    } finally {
      setIsLoading(false);
    }
  };

  const handleOpenNativePicker = async () => {
    if (isOpeningNative) return;
    if (isRemoteCloudHost()) {
      await handlePickFromMyComputer();
      return;
    }
    setIsOpeningNative(true);
    setNotice(null);
    try {
      const res = await pickNativeServerDirectory(
        targetKind,
        browseData?.currentPath || pathInput,
        { endpointUrl, token },
      );
      if (res.ok && res.path) {
        onSelect(res.path);
        onClose();
        return;
      }
      if (res.ok && res.cancelled) {
        return;
      }
      setIsOpeningNative(false);
      await handlePickFromMyComputer();
    } finally {
      setIsOpeningNative(false);
    }
  };

  const handleGoToPath = (e: React.FormEvent) => {
    e.preventDefault();
    void loadDirectory(pathInput.trim());
  };

  if (!isOpen) return null;

  const modalTitle =
    targetKind === 'cs2'
      ? t('dirBrowseCs2Title')
      : targetKind === 'csgo'
      ? t('dirBrowseCsgoTitle')
      : t('dirBrowseDefaultTitle');

  const expectedSuffix =
    targetKind === 'cs2'
      ? 'Counter-Strike Global Offensive\\game\\csgo\\cfg'
      : targetKind === 'csgo'
      ? 'Counter-Strike Global Offensive\\csgo\\cfg'
      : 'cfg';

  const currentSelectedPath = localFolder
    ? pathInput.trim() || localFolder.suggestedPath
    : browseData?.currentPath || pathInput.trim();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={modalTitle}
      data-testid="directory-browser-modal"
      className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/50 backdrop-blur-[1px] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-[#0284C7] shrink-0" />
              <span className="truncate">{modalTitle}</span>
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
              Usually ends with <code className="font-mono text-slate-700">{expectedSuffix}</code>
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="open-native-folder-picker-btn"
              disabled={isOpeningNative}
              onClick={() => void handleOpenNativePicker()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-60 text-[11px] font-semibold text-[#0F172A] transition-colors cursor-pointer"
              title="Open your computer's native Explorer / Finder folder dialog"
            >
              {isOpeningNative ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0284C7]" />
              ) : (
                <Monitor className="w-3.5 h-3.5 text-[#0284C7]" />
              )}
              <span>{isOpeningNative ? t('dirWaitingOs') : t('dirSystemPicker')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close folder browser"
              className="p-1.5 rounded-lg text-slate-400 hover:text-[#0F172A] hover:bg-slate-200/70 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Drives & Quick Jumps */}
        <div className="px-5 py-2.5 border-b border-slate-100 bg-white flex flex-wrap items-center gap-1.5">
          {localFolder ? (
            <>
              <span className="text-[11px] font-semibold text-sky-700 mr-1">
                My Computer ({localFolder.folderName}):
              </span>
              {KNOWN_WINDOWS_DRIVES.map((drive) => (
                <button
                  key={drive}
                  type="button"
                  onClick={() => setPathInput((prev) => replaceWindowsDrivePrefix(prev, drive))}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-mono font-semibold cursor-pointer ${
                    extractWindowsDrivePrefix(pathInput) === drive
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
                  }`}
                >
                  <HardDrive className="w-3 h-3 opacity-70" />
                  <span>{drive}\</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setLocalFolder(null);
                  setLocalHandleStack([]);
                }}
                className="ml-auto text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Switch to Server View
              </button>
            </>
          ) : (
            <>
              {(browseData?.roots ?? []).map((root) => (
                <button
                  key={root.path}
                  type="button"
                  onClick={() => void loadDirectory(root.path)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-mono font-semibold text-slate-700 cursor-pointer"
                >
                  <HardDrive className="w-3 h-3 text-slate-400" />
                  <span>{root.label}</span>
                </button>
              ))}

              {(browseData?.quickLinks ?? [])
                .filter((item) => item.exists)
                .map((link) => (
                  <button
                    key={link.path}
                    type="button"
                    onClick={() => void loadDirectory(link.path)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer ${
                      link.kind === 'cs2' || link.kind === 'csgo'
                        ? 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                        : 'border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800'
                    }`}
                  >
                    {(link.kind === 'cs2' || link.kind === 'csgo') && (
                      <Sparkles className="w-3 h-3 text-emerald-600" />
                    )}
                    <span>{link.label}</span>
                  </button>
                ))}
            </>
          )}
        </div>

        {/* Path Address Bar + Up + Filter */}
        <div className="px-5 py-3 border-b border-slate-100 space-y-2 bg-white">
          <form onSubmit={handleGoToPath} className="flex items-center gap-2">
            <button
              type="button"
              disabled={
                isLoading ||
                (localFolder ? localHandleStack.length <= 1 : !browseData?.parentPath)
              }
              onClick={() => {
                if (localFolder && localHandleStack.length > 1) {
                  void handleNavigateLocalStack(localHandleStack.slice(0, -1));
                } else if (!localFolder && browseData?.parentPath) {
                  void loadDirectory(browseData.parentPath);
                }
              }}
              title="Go up one folder"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 text-xs font-medium text-slate-700 shrink-0 cursor-pointer"
            >
              <ArrowUp className="w-3.5 h-3.5" />
              <span>Up</span>
            </button>

            <input
              type="text"
              data-testid="directory-browser-path-input"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              placeholder="Type or paste a full folder path..."
              className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
            />

            <button
              type="submit"
              disabled={isLoading || !pathInput.trim()}
              className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold shrink-0 cursor-pointer"
            >
              Go
            </button>
          </form>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter subfolders in current directory..."
              className="w-full pl-8 pr-3 py-1 rounded-md border border-slate-200 bg-slate-50 focus:bg-white text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7]"
            />
          </div>

          {notice && (
            <div
              className={`text-xs px-3 py-2 rounded-lg border ${
                notice.kind === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}
            >
              {notice.text}
            </div>
          )}
        </div>

        {/* Subdirectory List */}
        <div
          data-testid="directory-browser-list"
          className="flex-1 min-h-[220px] max-h-[340px] overflow-y-auto divide-y divide-slate-100 bg-white"
        >
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-[#0284C7]" />
              <span>{t('dirReadingFolders')}</span>
            </div>
          ) : localFolder ? (
            localFolder.subfolders.filter((sub) =>
              !filterText.trim()
                ? true
                : sub.name.toLowerCase().includes(filterText.trim().toLowerCase()),
            ).length === 0 ? (
              <div className="py-10 px-5 text-center text-xs text-slate-500">
                {filterText.trim()
                  ? `No subfolders matching "${filterText.trim()}" here.`
                  : 'No further subfolders in this folder on your computer. You can select this folder below.'}
              </div>
            ) : (
              localFolder.subfolders
                .filter((sub) =>
                  !filterText.trim()
                    ? true
                    : sub.name.toLowerCase().includes(filterText.trim().toLowerCase()),
                )
                .map((sub) => (
                  <button
                    key={sub.name}
                    type="button"
                    onClick={() => {
                      if (sub.handle) {
                        void handleNavigateLocalStack([
                          ...localHandleStack,
                          { name: sub.name, handle: sub.handle },
                        ]);
                      } else {
                        const pickKind =
                          targetKind === 'cs2' || targetKind === 'csgo' ? targetKind : 'generic';
                        const nextPath = inferWindowsPathFromPickedFolder({
                          kind: pickKind,
                          rootFolderName: localFolder.folderName,
                          relativeSegments: [...localFolder.relativeSegments, sub.name],
                          existingPath: pathInput,
                          driveLetter: extractWindowsDrivePrefix(pathInput),
                        });
                        setPathInput(nextPath);
                      }
                    }}
                    className="w-full px-5 py-2.5 text-left flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors cursor-pointer group"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Folder
                        className={`w-4 h-4 shrink-0 ${
                          sub.isCfgFolder
                            ? 'text-emerald-600'
                            : 'text-amber-500 group-hover:text-[#0284C7]'
                        }`}
                      />
                      <span className="text-xs font-medium text-[#0F172A] truncate">
                        {sub.name}
                      </span>
                      {sub.isCfgFolder && (
                        <span className="text-[10px] font-semibold text-emerald-700 shrink-0">
                          cfg folder
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                      {t('dirOpenFolder')}
                    </span>
                  </button>
                ))
            )
          ) : filteredDirectories.length === 0 ? (
            <div className="py-10 px-5 text-center text-xs text-slate-500">
              {filterText.trim()
                ? `No subfolders matching "${filterText.trim()}" here.`
                : 'No further subfolders in this directory. You can select this folder below.'}
            </div>
          ) : (
            filteredDirectories.map((entry) => (
              <button
                key={entry.path}
                type="button"
                onClick={() => void loadDirectory(entry.path)}
                className="w-full px-5 py-2.5 text-left flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors cursor-pointer group"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Folder
                    className={`w-4 h-4 shrink-0 ${
                      entry.isCfgFolder
                        ? 'text-emerald-600'
                        : 'text-amber-500 group-hover:text-[#0284C7]'
                    }`}
                  />
                  <span className="text-xs font-medium text-[#0F172A] truncate">{entry.name}</span>
                  {entry.isCfgFolder && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-700 shrink-0">
                      cfg folder
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-mono text-slate-400 shrink-0">{t('dirOpenFolder')}</span>
              </button>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/80 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Current Folder
            </div>
            <div
              data-testid="directory-browser-current-path"
              className="text-xs font-mono text-[#0F172A] truncate"
              title={currentSelectedPath}
            >
              {currentSelectedPath || 'No folder selected'}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
            >
              {t('btnCancel')}
            </button>
            <button
              type="button"
              data-testid="directory-browser-select-btn"
              disabled={!currentSelectedPath}
              onClick={() => {
                if (!currentSelectedPath) return;
                onSelect(currentSelectedPath);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{t('dirSelectFolder')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
