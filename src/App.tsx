import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppSettings, CalendarEvent, ViewMode } from './types';
import {
  addDays,
  addMonths,
  buildMonthGrid,
  createDefaultEvents,
  formatMonthYear,
  formatWeekday,
  getLunarInfo,
  toDateKey,
  WEEKDAY_HEADERS,
} from './utils/dateUtils';

const STORAGE_KEY = 'soft-calendar-local-v1';

const DEFAULT_SETTINGS: AppSettings = {
  language: 'en',
  showLunar: false,
  alwaysOnTop: false,
  lockPosition: false,
  autoLaunch: false,
  scale: 1,
};

const MIN_SCALE = 0.72;
const MAX_SCALE = 1.55;

function clampScale(v: number): number {
  return Math.round(Math.max(MIN_SCALE, Math.min(MAX_SCALE, v)) * 100) / 100;
}

type DrawerMode = 'none' | 'editor' | 'list' | 'settings';

export default function App() {
  const isElectron = Boolean(window.desktopApi?.isElectron);
  const [today, setToday] = useState<Date>(() => new Date());
  const todayKey = useMemo(() => toDateKey(today), [today]);

  const [viewMode, setViewMode] = useState<ViewMode>('week');
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [events, setEvents] = useState<CalendarEvent[]>(() => createDefaultEvents(new Date()));
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [hydrated, setHydrated] = useState(false);

  const [drawer, setDrawer] = useState<DrawerMode>('none');
  const [previewIndex, setPreviewIndex] = useState(0);

  // 编辑/新建日程表单状态
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTime, setFormTime] = useState('09:00');
  const [formTitle, setFormTitle] = useState('');
  const [formMeta, setFormMeta] = useState('');
  const [formRemind, setFormRemind] = useState(true);

  const stageRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const suppressNextClickRef = useRef(false);

  const lang = settings.language;
  const selectedKey = useMemo(() => toDateKey(selectedDate), [selectedDate]);

  const t = useMemo(() => {
    if (lang === 'zh') {
      return {
        week: '周',
        month: '月',
        today: '今',
        nothingPlanned: '暂无安排',
        newEvent: '新建日程',
        editEvent: '编辑日程',
        dayEvents: '当日日程',
        settings: '外观与偏好',
        titlePlaceholder: '日程标题，例如：团队例会',
        metaPlaceholder: '地点或时长（可选，如 1h / 家）',
        remindLabel: '到点桌面提醒',
        save: '保存',
        delete: '删除',
        close: '收起',
        langLabel: '界面语言',
        lunarLabel: '显示农历',
        lunarSub: '在日期旁显示农历信息',
        pinLabel: '始终置顶',
        pinSub: '悬浮在其他窗口上方',
        lockPosLabel: '位置固定',
        lockPosSub: '锁定卡片位置，防止误拖',
        autoLaunchLabel: '开机自启动',
        autoLaunchSub: '登录 Windows 时自动运行',
        hideToTray: '隐藏到托盘',
        quitApp: '退出应用',
        addAnother: '+ 添加',
        sizeLabel: '日历大小',
        sizeSub: '也可直接拖拽右下角缩放',
      };
    }
    return {
      week: 'Week',
      month: 'Month',
      today: 'Today',
      nothingPlanned: 'Nothing planned',
      newEvent: 'New event',
      editEvent: 'Edit event',
      dayEvents: 'Schedule',
      settings: 'Preferences',
      titlePlaceholder: 'Event title, e.g. Christmas dinner',
      metaPlaceholder: 'Place or duration (e.g. Home / 3h)',
      remindLabel: 'Desktop reminder',
      save: 'Save',
      delete: 'Delete',
      close: 'Close',
      langLabel: 'Language',
      lunarLabel: 'Lunar date',
      lunarSub: 'Show Chinese lunar date',
      pinLabel: 'Always on top',
      pinSub: 'Keep widget above windows',
      lockPosLabel: 'Lock position',
      lockPosSub: 'Prevent accidental dragging',
      autoLaunchLabel: 'Launch at login',
      autoLaunchSub: 'Start with Windows',
      hideToTray: 'Hide to tray',
      quitApp: 'Quit',
      addAnother: '+ Add',
      sizeLabel: 'Widget size',
      sizeSub: 'Or drag bottom-right corner',
    };
  }, [lang]);

  // 跨午夜自动更新 today
  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date();
      if (toDateKey(now) !== todayKey) {
        setToday(now);
      }
    }, 30000);
    return () => clearInterval(timer);
  }, [todayKey]);

  // 初始化加载持久化数据
  useEffect(() => {
    let active = true;
    async function init() {
      try {
        if (window.desktopApi) {
          const data = await window.desktopApi.loadData();
          if (!active) return;
          if (data?.events && Array.isArray(data.events)) {
            setEvents(data.events);
          }
          if (data?.settings || typeof data?.autoLaunch === 'boolean') {
            setSettings((prev) => ({
              ...prev,
              ...(data?.settings || {}),
              autoLaunch:
                typeof data?.autoLaunch === 'boolean'
                  ? data.autoLaunch
                  : Boolean(data?.settings?.autoLaunch),
            }));
          }
        } else {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed.events)) setEvents(parsed.events);
            if (parsed.settings) {
              setSettings((prev) => ({ ...prev, ...parsed.settings }));
            }
          }
        }
      } catch (err) {
        console.error('Failed to hydrate data:', err);
      } finally {
        if (active) setHydrated(true);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, []);

  // 监听托盘右键菜单同步过来的设置变更
  useEffect(() => {
    if (!window.desktopApi?.onSettingsSync) return;
    return window.desktopApi.onSettingsSync((patch) => {
      setSettings((prev) => ({ ...prev, ...patch }));
    });
  }, []);

  // 数据变动自动持久化
  useEffect(() => {
    if (!hydrated) return;
    if (window.desktopApi) {
      window.desktopApi.saveData({ events, settings });
    } else {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ events, settings }));
      } catch {
        // ignore storage quota errors
      }
    }
  }, [events, settings, hydrated]);

  // 动态通知 Electron 主进程同步透明窗口尺寸（精确匹配缩放比例，柔和投影不被裁切）
  useEffect(() => {
    if (!window.desktopApi?.resizeWindow || !cardRef.current) return;
    const cardEl = cardRef.current;
    let rafId = 0;

    const syncSize = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const scale = clampScale(settings.scale || 1);
        const width = Math.ceil(cardEl.offsetWidth * scale + 76);
        const height = Math.ceil(cardEl.offsetHeight * scale + 78);
        window.desktopApi?.resizeWindow(width, height);
      });
    };

    const observer = new ResizeObserver(syncSize);
    observer.observe(cardEl);
    syncSize();

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [viewMode, drawer, settings.showLunar, settings.scale, events.length]);

  // 键盘快捷键：Esc 收起抽屉，Ctrl +/-/0 快捷缩放
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && drawer !== 'none') {
        setDrawer('none');
      }
      if (e.ctrlKey && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        setSettings((p) => ({ ...p, scale: clampScale((p.scale || 1) + 0.08) }));
      } else if (e.ctrlKey && e.key === '-') {
        e.preventDefault();
        setSettings((p) => ({ ...p, scale: clampScale((p.scale || 1) - 0.08) }));
      } else if (e.ctrlKey && e.key === '0') {
        e.preventDefault();
        setSettings((p) => ({ ...p, scale: 1 }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawer]);

  // 全界面任意位置拖拽移动窗口（超过 4px 判定为拖动，轻点仍正常触发点击）
  function handleCardMouseDown(e: React.MouseEvent<HTMLElement>) {
    if (!isElectron || e.button !== 0 || settings.lockPosition) return;
    const target = e.target as HTMLElement;
    if (
      target.closest('input, textarea, select, [data-no-window-drag="true"]')
    ) {
      return;
    }

    const startX = e.screenX;
    const startY = e.screenY;
    let dragging = false;

    const onMouseMove = (moveEvent: MouseEvent) => {
      const dx = moveEvent.screenX - startX;
      const dy = moveEvent.screenY - startY;
      if (!dragging && Math.hypot(dx, dy) > 4) {
        dragging = true;
        setIsDragging(true);
        window.desktopApi?.startWindowDrag();
      }
      if (dragging) {
        window.desktopApi?.moveWindowDrag(dx, dy);
      }
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      if (dragging) {
        suppressNextClickRef.current = true;
        setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 80);
        setIsDragging(false);
        window.desktopApi?.endWindowDrag();
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  }

  function handleCardClickCapture(e: React.MouseEvent) {
    if (suppressNextClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressNextClickRef.current = false;
    }
  }

  function handleCardContextMenu(e: React.MouseEvent<HTMLElement>) {
    const target = e.target as HTMLElement;
    if (target.closest('input, textarea')) return;
    e.preventDefault();
    setDrawer((prev) => (prev === 'settings' ? 'none' : 'settings'));
  }

  // 右下角拖拽等比缩放日历
  function handleResizeMouseDown(e: React.MouseEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.screenX;
    const startY = e.screenY;
    const startScale = clampScale(settings.scale || 1);
    setIsResizing(true);

    const onMouseMove = (moveEvent: MouseEvent) => {
      const dx = moveEvent.screenX - startX;
      const dy = moveEvent.screenY - startY;
      const delta = (dx + dy) / 520;
      const nextScale = clampScale(startScale + delta);
      setSettings((prev) => (prev.scale === nextScale ? prev : { ...prev, scale: nextScale }));
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      setIsResizing(false);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  }

  // 按日期聚合日程并按时间排序
  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const ev of events) {
      const list = map.get(ev.date) || [];
      list.push(ev);
      map.set(ev.date, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.time.localeCompare(b.time));
    }
    return map;
  }, [events]);

  const selectedEvents = useMemo(
    () => eventsByDate.get(selectedKey) || [],
    [eventsByDate, selectedKey]
  );

  // 切换日期时重置预览索引
  useEffect(() => {
    setPreviewIndex(0);
  }, [selectedKey]);

  const activePreviewEvent =
    selectedEvents.length > 0
      ? selectedEvents[previewIndex % selectedEvents.length]
      : null;

  const { rows, selectedRowIndex } = useMemo(
    () => buildMonthGrid(selectedDate, todayKey),
    [selectedDate, todayKey]
  );

  const selectedLunar = useMemo(() => getLunarInfo(selectedDate), [selectedDate]);

  function openNewEventDrawer() {
    setEditingId(null);
    const now = new Date();
    const nextHour = String((now.getHours() + 1) % 24).padStart(2, '0');
    setFormTime(`${nextHour}:00`);
    setFormTitle('');
    setFormMeta('');
    setFormRemind(true);
    setDrawer('editor');
    setTimeout(() => titleInputRef.current?.focus(), 60);
  }

  function openEditEventDrawer(ev: CalendarEvent) {
    setEditingId(ev.id);
    setFormTime(ev.time);
    setFormTitle(ev.title);
    setFormMeta(ev.meta);
    setFormRemind(ev.remind);
    setDrawer('editor');
    setTimeout(() => titleInputRef.current?.focus(), 60);
  }

  function handleSaveEvent(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = formTitle.trim();
    if (!trimmed) {
      titleInputRef.current?.focus();
      return;
    }

    if (editingId) {
      setEvents((prev) =>
        prev.map((item) =>
          item.id === editingId
            ? {
                ...item,
                date: selectedKey,
                time: formTime || '09:00',
                title: trimmed,
                meta: formMeta.trim(),
                remind: formRemind,
              }
            : item
        )
      );
    } else {
      const created: CalendarEvent = {
        id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        date: selectedKey,
        time: formTime || '09:00',
        title: trimmed,
        meta: formMeta.trim(),
        remind: formRemind,
      };
      setEvents((prev) => [...prev, created]);
    }
    setDrawer('none');
    setEditingId(null);
  }

  function handleDeleteEvent(id: string) {
    setEvents((prev) => prev.filter((item) => item.id !== id));
    if (editingId === id) {
      setDrawer('none');
      setEditingId(null);
    }
  }

  function handleStepPeriod(delta: number) {
    setSelectedDate((prev) =>
      viewMode === 'week' ? addDays(prev, delta * 7) : addMonths(prev, delta)
    );
  }

  function handleWheelGrid(e: React.WheelEvent) {
    if (Math.abs(e.deltaY) < 12) return;
    handleStepPeriod(e.deltaY > 0 ? 1 : -1);
  }

  function handleTogglePin() {
    const next = !settings.alwaysOnTop;
    setSettings((prev) => ({ ...prev, alwaysOnTop: next }));
    window.desktopApi?.setAlwaysOnTop(next);
  }

  function handleToggleAutoLaunch() {
    const next = !settings.autoLaunch;
    setSettings((prev) => ({ ...prev, autoLaunch: next }));
    window.desktopApi?.setAutoLaunch(next);
  }

  const currentScale = clampScale(settings.scale || 1);

  return (
    <div ref={stageRef} className={`stage ${isElectron ? '' : 'is-web'}`}>
      <main
        ref={cardRef}
        className={`calendar-card ${isDragging ? 'is-dragging' : ''} ${
          settings.lockPosition ? 'is-locked' : ''
        }`}
        style={{ zoom: currentScale }}
        aria-label="Soft Calendar"
        onMouseDown={handleCardMouseDown}
        onClickCapture={handleCardClickCapture}
        onContextMenu={handleCardContextMenu}
      >
        {/* 顶部栏：Week / Month 切换 + 设置圆钮 */}
        <header className="top-bar drag-region">
          <div className="segmented-well no-drag" role="tablist" aria-label="Calendar view">
            <div className={`segmented-thumb ${viewMode === 'month' ? 'is-month' : ''}`} />
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'week'}
              className={`segmented-btn ${viewMode === 'week' ? 'active' : ''}`}
              onClick={() => setViewMode('week')}
            >
              {t.week}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'month'}
              className={`segmented-btn ${viewMode === 'month' ? 'active' : ''}`}
              onClick={() => setViewMode('month')}
            >
              {t.month}
            </button>
          </div>

          <button
            type="button"
            className={`icon-circle-btn no-drag ${drawer === 'settings' ? 'active' : ''}`}
            aria-label={t.settings}
            title={t.settings}
            onClick={() => setDrawer((prev) => (prev === 'settings' ? 'none' : 'settings'))}
          >
            {/* 原版双横线滑块调节图标 */}
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <line x1="2.5" y1="5.2" x2="13.5" y2="5.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
              <circle cx="5.8" cy="5.2" r="1.7" fill="#f3f5f9" stroke="currentColor" strokeWidth="1.35" />
              <line x1="2.5" y1="10.8" x2="13.5" y2="10.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
              <circle cx="10.4" cy="10.8" r="1.7" fill="#f3f5f9" stroke="currentColor" strokeWidth="1.35" />
            </svg>
          </button>
        </header>

        {/* 主日期 Hero 区域（支持鼠标拖拽桌面小组件） */}
        <section className="hero-header drag-region">
          <div className="hero-day-wrap">
            <span key={selectedKey} className="hero-day">
              {selectedDate.getDate()}
            </span>
          </div>

          <div className="hero-meta">
            <span key={`wk-${selectedKey}-${lang}`} className="hero-weekday">
              {formatWeekday(selectedDate, lang)}
            </span>
            <div className="hero-month-row">
              <div className="nav-pills no-drag">
                <button
                  type="button"
                  className="nav-mini-btn"
                  aria-label="Previous"
                  onClick={() => handleStepPeriod(-1)}
                >
                  ‹
                </button>
                <button
                  type="button"
                  className="nav-mini-btn"
                  onClick={() => setSelectedDate(new Date())}
                >
                  {t.today}
                </button>
                <button
                  type="button"
                  className="nav-mini-btn"
                  aria-label="Next"
                  onClick={() => handleStepPeriod(1)}
                >
                  ›
                </button>
              </div>
              <span className="hero-month">{formatMonthYear(selectedDate, lang)}</span>
            </div>
            {settings.showLunar && selectedLunar.monthText && (
              <span className="hero-lunar">
                {lang === 'zh'
                  ? `农历 ${selectedLunar.monthText}${selectedLunar.dayText}`
                  : `${selectedLunar.monthText}${selectedLunar.dayText}`}
              </span>
            )}
          </div>
        </section>

        {/* 中间日期凹槽面板 */}
        <section className="calendar-well no-drag" onWheel={handleWheelGrid}>
          <div className="weekday-row">
            {WEEKDAY_HEADERS[lang].map((label, idx) => (
              <span
                key={`${lang}-${idx}`}
                className={`weekday-cell ${idx >= 5 ? 'is-weekend' : ''}`}
              >
                {label}
              </span>
            ))}
          </div>

          <div className="weeks-container">
            {rows.map((week, rowIdx) => {
              const isCollapsed = viewMode === 'week' && rowIdx !== selectedRowIndex;
              return (
                <div
                  key={`row-${rowIdx}`}
                  className={`week-row-wrapper ${isCollapsed ? 'is-collapsed' : ''} ${
                    settings.showLunar ? 'has-lunar' : ''
                  }`}
                >
                  <div className="week-row">
                    {week.map((cell) => {
                      const isSelected = cell.key === selectedKey;
                      const dayEvents = eventsByDate.get(cell.key) || [];
                      const dotCount = Math.min(dayEvents.length, 3);
                      const lunarShort = settings.showLunar ? getLunarInfo(cell.date).shortText : '';

                      return (
                        <button
                          key={cell.key}
                          type="button"
                          className={`day-cell ${isSelected ? 'is-selected' : ''} ${
                            !cell.inCurrentMonth && viewMode === 'month' ? 'is-outside' : ''
                          } ${cell.isToday ? 'is-today' : ''} ${
                            settings.showLunar ? 'has-lunar' : ''
                          }`}
                          onClick={() => setSelectedDate(cell.date)}
                          onDoubleClick={() => {
                            setSelectedDate(cell.date);
                            openNewEventDrawer();
                          }}
                        >
                          <span className="day-num">{cell.dayNum}</span>
                          {settings.showLunar && (
                            <span className="day-lunar-mini">{lunarShort}</span>
                          )}
                          <span className="event-dots" aria-hidden="true">
                            {Array.from({ length: dotCount }).map((_, i) => (
                              <span key={i} className="event-dot" />
                            ))}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 底部日程预览与新增按钮 */}
        <footer className="bottom-bar no-drag">
          <button
            type="button"
            className="event-preview-well"
            onClick={() => {
              if (selectedEvents.length === 0) {
                openNewEventDrawer();
              } else if (selectedEvents.length === 1) {
                openEditEventDrawer(selectedEvents[0]);
              } else {
                setDrawer((prev) => (prev === 'list' ? 'none' : 'list'));
              }
            }}
          >
            {activePreviewEvent ? (
              <>
                <span key={activePreviewEvent.id} className="event-preview-main">
                  <span className="event-accent-bar" />
                  <span className="event-time">{activePreviewEvent.time}</span>
                  <span className="event-title">{activePreviewEvent.title}</span>
                  {activePreviewEvent.meta && (
                    <span className="event-meta">{activePreviewEvent.meta}</span>
                  )}
                </span>
                {selectedEvents.length > 1 && (
                  <span
                    className="event-count-badge"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPreviewIndex((prev) => (prev + 1) % selectedEvents.length);
                    }}
                    title={lang === 'zh' ? '点击切换下一条日程' : 'Next event'}
                  >
                    {(previewIndex % selectedEvents.length) + 1}/{selectedEvents.length}
                  </span>
                )}
              </>
            ) : (
              <span className="event-empty">{t.nothingPlanned}</span>
            )}
          </button>

          <button
            type="button"
            className={`add-circle-btn ${drawer === 'editor' ? 'is-open' : ''}`}
            aria-label={t.newEvent}
            title={t.newEvent}
            onClick={() => {
              if (drawer === 'editor') {
                setDrawer('none');
              } else {
                openNewEventDrawer();
              }
            }}
          >
            <svg width="17" height="17" viewBox="0 0 17 17" fill="none">
              <path
                d="M8.5 3.2V13.8M3.2 8.5H13.8"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </footer>

        {/* 展开抽屉 1：当日多条日程列表 */}
        {drawer === 'list' && (
          <section className="drawer-panel no-drag">
            <div className="drawer-header">
              <span className="drawer-title">
                {t.dayEvents} · {selectedKey}
              </span>
              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  type="button"
                  className="drawer-close-link"
                  style={{ color: 'var(--accent)', fontWeight: 500 }}
                  onClick={openNewEventDrawer}
                >
                  {t.addAnother}
                </button>
                <button
                  type="button"
                  className="drawer-close-link"
                  onClick={() => setDrawer('none')}
                >
                  {t.close}
                </button>
              </div>
            </div>

            <div className="day-event-list">
              {selectedEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="day-event-item"
                  onClick={() => openEditEventDrawer(ev)}
                >
                  <div className="day-event-item-left">
                    <span className="event-accent-bar" />
                    <span className="event-time">{ev.time}</span>
                    <span className="event-title">{ev.title}</span>
                    {ev.meta && <span className="event-meta">{ev.meta}</span>}
                  </div>
                  <button
                    type="button"
                    className="day-event-delete"
                    aria-label={t.delete}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteEvent(ev.id);
                    }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 展开抽屉 2：新建 / 编辑日程 */}
        {drawer === 'editor' && (
          <form className="drawer-panel no-drag" onSubmit={handleSaveEvent}>
            <div className="drawer-header">
              <span className="drawer-title">
                {editingId ? t.editEvent : t.newEvent} · {selectedKey}
              </span>
              <button
                type="button"
                className="drawer-close-link"
                onClick={() => setDrawer('none')}
              >
                {t.close}
              </button>
            </div>

            <div className="form-row">
              <input
                type="time"
                className="soft-input time-input"
                value={formTime}
                onChange={(e) => setFormTime(e.target.value)}
                required
              />
              <input
                ref={titleInputRef}
                type="text"
                className="soft-input"
                placeholder={t.titlePlaceholder}
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                maxLength={60}
              />
            </div>

            <input
              type="text"
              className="soft-input"
              placeholder={t.metaPlaceholder}
              value={formMeta}
              onChange={(e) => setFormMeta(e.target.value)}
              maxLength={28}
            />

            <div className="form-footer">
              <label className="remind-toggle">
                <input
                  type="checkbox"
                  checked={formRemind}
                  onChange={(e) => setFormRemind(e.target.checked)}
                />
                <span>{t.remindLabel}</span>
              </label>

              <div className="form-actions">
                {editingId && (
                  <button
                    type="button"
                    className="soft-btn danger"
                    onClick={() => handleDeleteEvent(editingId)}
                  >
                    {t.delete}
                  </button>
                )}
                <button type="submit" className="soft-btn primary">
                  {t.save}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* 展开抽屉 3：右上角偏好设置 */}
        {drawer === 'settings' && (
          <section className="drawer-panel no-drag">
            <div className="drawer-header">
              <span className="drawer-title">{t.settings}</span>
              <button
                type="button"
                className="drawer-close-link"
                onClick={() => setDrawer('none')}
              >
                {t.close}
              </button>
            </div>

            <div className="settings-list">
              <div className="setting-row">
                <span>{t.langLabel}</span>
                <div className="mini-pill-switch">
                  <button
                    type="button"
                    className={`mini-pill-option ${lang === 'en' ? 'active' : ''}`}
                    onClick={() => setSettings((p) => ({ ...p, language: 'en' }))}
                  >
                    EN
                  </button>
                  <button
                    type="button"
                    className={`mini-pill-option ${lang === 'zh' ? 'active' : ''}`}
                    onClick={() => setSettings((p) => ({ ...p, language: 'zh' }))}
                  >
                    中文
                  </button>
                </div>
              </div>

              <div className="setting-row">
                <div className="setting-label">
                  <span>{t.sizeLabel}</span>
                  <span className="setting-sub">{t.sizeSub}</span>
                </div>
                <div className="scale-control" data-no-window-drag="true">
                  <input
                    type="range"
                    className="scale-slider"
                    min={Math.round(MIN_SCALE * 100)}
                    max={Math.round(MAX_SCALE * 100)}
                    step={2}
                    value={Math.round(currentScale * 100)}
                    onChange={(e) =>
                      setSettings((p) => ({
                        ...p,
                        scale: clampScale(Number(e.target.value) / 100),
                      }))
                    }
                  />
                  <button
                    type="button"
                    className="scale-value-btn"
                    title={lang === 'zh' ? '点击恢复 100%' : 'Reset to 100%'}
                    onClick={() => setSettings((p) => ({ ...p, scale: 1 }))}
                  >
                    {Math.round(currentScale * 100)}%
                  </button>
                </div>
              </div>

              <div className="setting-row">
                <div className="setting-label">
                  <span>{t.lunarLabel}</span>
                  <span className="setting-sub">{t.lunarSub}</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.showLunar}
                  className={`soft-switch ${settings.showLunar ? 'on' : ''}`}
                  onClick={() => setSettings((p) => ({ ...p, showLunar: !p.showLunar }))}
                >
                  <span className="soft-switch-knob" />
                </button>
              </div>

              {isElectron && (
                <>
                  <div className="setting-row">
                    <div className="setting-label">
                      <span>{t.pinLabel}</span>
                      <span className="setting-sub">{t.pinSub}</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.alwaysOnTop}
                      className={`soft-switch ${settings.alwaysOnTop ? 'on' : ''}`}
                      onClick={handleTogglePin}
                    >
                      <span className="soft-switch-knob" />
                    </button>
                  </div>

                  <div className="setting-row">
                    <div className="setting-label">
                      <span>{t.lockPosLabel}</span>
                      <span className="setting-sub">{t.lockPosSub}</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.lockPosition}
                      className={`soft-switch ${settings.lockPosition ? 'on' : ''}`}
                      onClick={() =>
                        setSettings((p) => ({ ...p, lockPosition: !p.lockPosition }))
                      }
                    >
                      <span className="soft-switch-knob" />
                    </button>
                  </div>

                  <div className="setting-row">
                    <div className="setting-label">
                      <span>{t.autoLaunchLabel}</span>
                      <span className="setting-sub">{t.autoLaunchSub}</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.autoLaunch}
                      className={`soft-switch ${settings.autoLaunch ? 'on' : ''}`}
                      onClick={handleToggleAutoLaunch}
                    >
                      <span className="soft-switch-knob" />
                    </button>
                  </div>

                  <div className="settings-footer-actions">
                    <button
                      type="button"
                      className="soft-btn"
                      onClick={() => {
                        setDrawer('none');
                        window.desktopApi?.hideWindow();
                      }}
                    >
                      {t.hideToTray}
                    </button>
                    <button
                      type="button"
                      className="soft-btn danger"
                      onClick={() => window.desktopApi?.quitApp()}
                    >
                      {t.quitApp}
                    </button>
                  </div>
                </>
              )}
              <div className="designer-credit">
                {lang === 'zh' ? '设计者：jian' : 'Designed by jian'}
              </div>
            </div>
          </section>
        )}
        {/* 右下角隐形等比缩放手柄 */}
        <div
          className={`resize-handle ${isResizing ? 'is-resizing' : ''}`}
          data-no-window-drag="true"
          title={lang === 'zh' ? '拖拽调整日历大小' : 'Drag to resize'}
          onMouseDown={handleResizeMouseDown}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
            <path
              d="M9 1L1 9M9 5L5 9"
              stroke="currentColor"
              strokeWidth="1.25"
              strokeLinecap="round"
            />
          </svg>
        </div>
      </main>
    </div>
  );
}
