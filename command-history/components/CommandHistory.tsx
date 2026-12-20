// History button for the console input (Blueprint slot Server.Terminal.CommandRow). Entries come from the server's
// activity log, so they cover every user and say who ran each command and when. Users without activity.read get the
// history that the console itself keeps in this browser.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import copy from 'copy-to-clipboard';
import { formatDistanceToNowStrict } from 'date-fns';
import { ClipboardCopyIcon, ClockIcon, ReplyIcon } from '@heroicons/react/outline';
import http from '@/api/http';
import { ActivityLog, Transformers } from '@definitions/user';
import { ServerContext } from '@/state/server';
import { usePermissions } from '@/plugins/usePermissions';
import Spinner from '@/components/elements/Spinner';

const LIMIT = 50;
// Same size as the console's own history (Console.tsx keeps the last 32 commands).
const LOCAL_LIMIT = 32;
// Wings reports activity in batches, up to about a minute late. A command sent from this browser is listed as pending
// until its activity entry arrives; after this long it stays in the list as unconfirmed rather than disappearing, since
// some Wings builds never report console commands.
const PENDING_TTL_MS = 120_000;
// Pending commands are compared with activity entries in server time (see serverOffsetMs). Both clocks only have
// second resolution here, so an entry this much older than a pending command still counts as that command. It has to
// stay short: a wider window lets an earlier run of the same command confirm a repeat that has not arrived yet.
const MATCH_TOLERANCE_MS = 5_000;

interface PendingCommand {
    key: string;
    command: string;
    sentAt: number;
}

interface ActivityPage {
    entries: ActivityLog[];
    // Server clock minus browser clock, taken from the Date header of the response.
    serverOffsetMs: number;
}

interface Entry {
    key: string;
    command: string;
    // Second line under the command; null when there is nothing to say (local history).
    detail: string | null;
}

// Console.tsx stores its history with usePersistedState under this key, newest first.
const readLocalHistory = (serverId: string): string[] => {
    try {
        const value = JSON.parse(localStorage.getItem(`${serverId}:command_history`) || '[]');

        return Array.isArray(value) ? value.filter((c): c is string => typeof c === 'string') : [];
    } catch {
        return [];
    }
};

const findConsoleInput = (root: HTMLElement | null): HTMLInputElement | null =>
    root?.parentElement?.querySelector<HTMLInputElement>('input') ?? null;

const isTransparent = (color: string) => {
    const parts = color
        .match(/rgba?\(([^)]+)\)/)?.[1]
        .split(/[\s,/]+/)
        .filter(Boolean);

    return color === 'transparent' || (parts?.length === 4 && parseFloat(parts[3]) === 0);
};

// The list takes its colours from the console input, so it matches whatever theme the panel uses: the input's text
// colour, and the background of the input or, when it is see-through, of the first element behind it that is not.
const readTheme = (input: HTMLInputElement | null): React.CSSProperties => {
    if (!input) return {};
    let background = '';
    for (let el: HTMLElement | null = input; el && !background; el = el.parentElement) {
        const color = getComputedStyle(el).backgroundColor;
        if (!isTransparent(color)) background = color;
    }

    return {
        '--kyu-ch-text': getComputedStyle(input).color,
        ...(background ? { '--kyu-ch-base': background } : {}),
    } as React.CSSProperties;
};

const text = 'var(--kyu-ch-text, #e5e7eb)';
const base = 'var(--kyu-ch-base, #1f2937)';
const tint = (percent: number) => `color-mix(in srgb, ${text} ${percent}%, transparent)`;

// Hover states can't be inline styles. Everything is scoped to the component's own data attributes.
const STYLES = `
[data-kyu-ch-toggle] { color: ${tint(65)}; }
[data-kyu-ch-toggle]:hover, [data-kyu-ch-toggle][aria-expanded='true'] { color: ${text}; }
[data-kyu-command-history] {
    background: color-mix(in srgb, ${text} 6%, ${base});
    border: 1px solid ${tint(14)};
    color: ${text};
}
[data-kyu-command-history] [data-kyu-ch-head] { border-bottom: 1px solid ${tint(14)}; }
[data-kyu-command-history] [data-kyu-ch-muted] { color: ${tint(60)}; }
[data-kyu-command-history] [data-kyu-ch-error] { color: color-mix(in srgb, #f87171 70%, ${text}); }
[data-kyu-command-history] [data-kyu-ch-row]:hover { background: ${tint(8)}; }
[data-kyu-command-history] [data-kyu-ch-icon] { color: ${tint(60)}; }
[data-kyu-command-history] [data-kyu-ch-icon]:hover:not(:disabled) { color: ${text}; }
`;

// Each activity entry confirms at most one pending command, so the same command sent twice stays pending until both
// runs have arrived. Pending commands are matched oldest first against the oldest entry that fits.
const unconfirmed = (pending: PendingCommand[], page: ActivityPage): PendingCommand[] => {
    const used = new Set<string>();
    const oldestFirst = [...page.entries].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
    const confirmed = new Set<string>();
    [...pending]
        .sort((a, b) => a.sentAt - b.sentAt)
        .forEach((p) => {
            const sentAtServer = p.sentAt + page.serverOffsetMs;
            const match = oldestFirst.find(
                (a) =>
                    !used.has(a.id) &&
                    a.properties.command === p.command &&
                    a.timestamp.getTime() >= sentAtServer - MATCH_TOLERANCE_MS,
            );
            if (match) {
                used.add(match.id);
                confirmed.add(p.key);
            }
        });

    return pending.filter((p) => !confirmed.has(p.key));
};

const offsetFromDateHeader = (header: unknown): number => {
    const serverNow = typeof header === 'string' ? Date.parse(header) : NaN;

    return Number.isNaN(serverNow) ? 0 : serverNow - Date.now();
};

export default () => {
    const serverId = ServerContext.useStoreState((state) => state.server.data?.id ?? '');
    const uuid = ServerContext.useStoreState((state) => state.server.data?.uuid ?? '');
    const { connected, instance } = ServerContext.useStoreState((state) => state.socket);
    const [canReadActivity] = usePermissions('activity.read');

    const [open, setOpen] = useState(false);
    const [pending, setPending] = useState<PendingCommand[]>([]);
    const [localHistory, setLocalHistory] = useState<string[]>([]);
    const [theme, setTheme] = useState<React.CSSProperties>({});
    const rootRef = useRef<HTMLSpanElement>(null);

    const { data: activityPage, error } = useSWR<ActivityPage>(
        open && canReadActivity ? ['kyucommandhistory', uuid] : null,
        async () => {
            const { data, headers } = await http.get(`/api/client/servers/${uuid}/activity`, {
                params: {
                    'filter[event]': 'server:console.command',
                    sort: '-timestamp',
                    per_page: LIMIT,
                    include: ['actor'],
                },
            });

            return {
                entries: (data.data || []).map(Transformers.toActivityLog),
                serverOffsetMs: offsetFromDateHeader(headers.date),
            };
        },
        { refreshInterval: 15000 },
    );

    const recordSent = useCallback(
        (command: string) => {
            if (canReadActivity) {
                const sentAt = Date.now();
                setPending((list) =>
                    [{ key: `pending-${sentAt}-${list.length}`, command, sentAt }, ...list].slice(0, LIMIT),
                );
            } else {
                setLocalHistory((list) => [command, ...list].slice(0, LOCAL_LIMIT));
            }
        },
        [canReadActivity],
    );

    // The console input is a sibling of this component and sends on Enter. This listener sits on the input itself, so
    // it runs before React's delegated handler clears the value.
    useEffect(() => {
        const input = findConsoleInput(rootRef.current);
        if (!input) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Enter' && input.value.length > 0) recordSent(input.value);
        };
        input.addEventListener('keydown', onKeyDown);

        return () => input.removeEventListener('keydown', onKeyDown);
    }, [recordSent]);

    // The button sits over the right end of the input, which only leaves 16px there: without room for the button, the
    // end of a long command would be hidden under it. An inline style also wins over themes that restyle the input.
    useEffect(() => {
        const input = findConsoleInput(rootRef.current);
        const button = rootRef.current;
        if (!input || !button) return;
        const previous = input.style.paddingRight;
        input.style.paddingRight = `${button.offsetWidth + 8}px`;

        return () => {
            input.style.paddingRight = previous;
        };
    }, []);

    // Read again on every mount: themes can be switched without a reload.
    useLayoutEffect(() => setTheme(readTheme(findConsoleInput(rootRef.current))), []);

    useEffect(() => {
        if (open && !canReadActivity) setLocalHistory(readLocalHistory(serverId));
    }, [open, canReadActivity, serverId]);

    useEffect(() => {
        if (activityPage) setPending((list) => unconfirmed(list, activityPage));
    }, [activityPage]);

    const activity = activityPage?.entries;

    useEffect(() => {
        if (!open) return;
        const close = (e: MouseEvent | KeyboardEvent) => {
            const outside = e instanceof MouseEvent && !rootRef.current?.contains(e.target as Node);
            if (outside || (e instanceof KeyboardEvent && e.key === 'Escape')) setOpen(false);
        };
        document.addEventListener('mousedown', close);
        document.addEventListener('keydown', close);

        return () => {
            document.removeEventListener('mousedown', close);
            document.removeEventListener('keydown', close);
        };
    }, [open]);

    // Newest first. Pending commands are placed by when they were sent, so ones that were never confirmed sink among
    // the activity entries instead of staying at the top.
    const entries: Entry[] = canReadActivity
        ? [
              ...pending.map((p) => ({
                  at: p.sentAt,
                  key: p.key,
                  command: p.command,
                  detail:
                      Date.now() - p.sentAt < PENDING_TTL_MS
                          ? 'You · just now · pending'
                          : `You · ${formatDistanceToNowStrict(p.sentAt, { addSuffix: true })} · not in the activity log`,
              })),
              ...(activity || []).map((a) => ({
                  // Activity times are the server's clock; pending ones are the browser's.
                  at: a.timestamp.getTime() - (activityPage?.serverOffsetMs ?? 0),
                  key: a.id,
                  command: String(a.properties.command ?? ''),
                  detail: [
                      a.relationships.actor?.username ?? (a.isApi ? 'API' : 'System'),
                      formatDistanceToNowStrict(a.timestamp, { addSuffix: true }),
                  ].join(' · '),
              })),
          ]
              .sort((a, b) => b.at - a.at)
              .map(({ key, command, detail }) => ({ key, command, detail }))
        : localHistory.map((command, i) => ({ key: `local-${i}`, command, detail: null }));

    const runAgain = (command: string) => {
        if (!instance) return;
        instance.send('send command', command);
        // Commands sent from here skip the console's own history, so without activity.read there is nothing to update.
        if (canReadActivity) recordSent(command);
    };

    // The console input is uncontrolled: setting its value is enough for Enter to send it.
    const putInInput = (command: string) => {
        const input = findConsoleInput(rootRef.current);
        if (!input) return;
        input.value = command;
        input.focus();
        setOpen(false);
    };

    // A span, not a div: themes style the divs of the console input row by position, and one more div there would
    // pick up their rules.
    return (
        <span ref={rootRef} className={'absolute top-0 right-0 h-full z-10'} style={theme}>
            <style>{STYLES}</style>
            <button
                type={'button'}
                title={'Command history'}
                aria-label={'Command history'}
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
                data-kyu-ch-toggle
                className={'flex items-center h-full px-3 transition-colors duration-100'}
            >
                <ClockIcon className={'w-4 h-4'} />
            </button>
            {open && (
                <div
                    data-kyu-command-history
                    className={
                        // On small screens the console sits at the top of the page, so the list opens downwards.
                        'absolute top-full mt-2 sm:top-auto sm:mt-0 sm:bottom-full sm:mb-2 right-0 w-screen max-w-[calc(100vw-2rem)] sm:max-w-xl rounded shadow-lg overflow-hidden'
                    }
                >
                    <div data-kyu-ch-head className={'flex items-center justify-between px-3 py-2'}>
                        <span className={'text-sm font-medium'}>Command history</span>
                        <span data-kyu-ch-muted className={'text-xs'}>
                            {canReadActivity ? 'All users · can take up to a minute to show up' : 'This browser only'}
                        </span>
                    </div>
                    <div className={'max-h-[35vh] sm:max-h-80 overflow-y-auto'}>
                        {canReadActivity && !activity && !error ? (
                            <div className={'py-6'}>
                                <Spinner size={'small'} centered />
                            </div>
                        ) : error ? (
                            <p data-kyu-ch-error className={'px-3 py-4 text-sm'}>
                                Could not load the history.
                            </p>
                        ) : !entries.length ? (
                            <p data-kyu-ch-muted className={'px-3 py-4 text-sm'}>
                                No commands yet.
                            </p>
                        ) : (
                            entries.map((e) => (
                                <div key={e.key} data-kyu-ch-row className={'flex items-center gap-2 px-3 py-1.5'}>
                                    <button
                                        type={'button'}
                                        onClick={() => putInInput(e.command)}
                                        title={'Put it in the console input'}
                                        className={'flex-1 min-w-0 text-left'}
                                    >
                                        <span className={'block font-mono text-sm truncate'}>{e.command}</span>
                                        {e.detail && (
                                            <span data-kyu-ch-muted className={'block text-xs truncate'}>
                                                {e.detail}
                                            </span>
                                        )}
                                    </button>
                                    <button
                                        type={'button'}
                                        title={'Copy'}
                                        aria-label={'Copy'}
                                        onClick={() => copy(e.command)}
                                        data-kyu-ch-icon
                                        className={'p-1'}
                                    >
                                        <ClipboardCopyIcon className={'w-4 h-4'} />
                                    </button>
                                    <button
                                        type={'button'}
                                        title={'Run again'}
                                        aria-label={'Run again'}
                                        disabled={!connected || !instance}
                                        onClick={() => runAgain(e.command)}
                                        data-kyu-ch-icon
                                        className={'p-1 disabled:opacity-50'}
                                    >
                                        <ReplyIcon className={'w-4 h-4'} />
                                    </button>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            )}
        </span>
    );
};
