'use client';

import { Fragment, type MouseEvent } from 'react';
import { RotateCcw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/src/i18n/navigation';
import { normalizeAppPathname } from '@/src/lib/currentUserPrivileges';
import {
  parseAssistantAnswer,
  type AnswerSegment,
  type AssistantEntry,
  type AssistantLink,
} from '@/src/lib/assistantChat';

function SegmentText({ segment }: { segment: AnswerSegment }) {
  return segment.bold ? (
    <strong className="font-semibold">{segment.text}</strong>
  ) : (
    <>{segment.text}</>
  );
}

/** A line's segments, with the consecutive ones of one link side by side. */
function groupLinks(segments: AnswerSegment[]) {
  const groups: { href: string | null; segments: AnswerSegment[] }[] = [];
  segments.forEach((segment, index) => {
    const previous = segments[index - 1];
    const group = groups.at(-1);
    if (group && segment.link && previous?.link?.id === segment.link.id) {
      group.segments.push(segment);
    } else {
      groups.push({ href: segment.link?.href ?? null, segments: [segment] });
    }
  });
  return groups;
}

const LINK =
  'rounded-sm text-sky-700 underline underline-offset-4 hover:text-sky-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400';

/**
 * An answer's text with its line breaks, `**bold**`, and page links, built
 * from text nodes and the app's own `Link`: whatever the answer contains,
 * nothing in it is ever rendered as HTML.
 *
 * A link opens the page inside the app, as the sidebar does: the `Link` adds
 * the current locale to the menu's `href` (`/en/invoices/create`) and
 * navigates without reloading, so the chat stays. `onLinkClick` hears a plain
 * click; Ctrl-, Cmd-, Shift- and middle-click open a new tab as usual.
 */
export function AssistantAnswerText({
  text,
  links,
  onLinkClick,
}: {
  text: string;
  links?: readonly AssistantLink[];
  onLinkClick?: () => void;
}) {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    onLinkClick?.();
  };

  return (
    <>
      {parseAssistantAnswer(text, links).map((segments, line) => (
        <Fragment key={line}>
          {line > 0 && '\n'}
          {groupLinks(segments).map((group, part) =>
            group.href ? (
              <Link
                key={part}
                // Without a stray locale, so `Link` never adds it twice.
                href={normalizeAppPathname(group.href)}
                onClick={handleClick}
                className={LINK}
              >
                {group.segments.map((segment, index) => (
                  <SegmentText key={index} segment={segment} />
                ))}
              </Link>
            ) : (
              <SegmentText key={part} segment={group.segments[0]} />
            ),
          )}
        </Fragment>
      ))}
    </>
  );
}

// Each message takes its direction from its own text (`dir="auto"`, line by
// line), because an employee can write English while the CRM is in Arabic.
// The row around it keeps the page's direction, so it stays on its side.
const TEXT =
  'whitespace-pre-wrap break-words [overflow-wrap:anywhere] [unicode-bidi:plaintext]';

interface AssistantMessageProps {
  entry: AssistantEntry;
  canRetry: boolean;
  onRetry: () => void;
  /** A page link in an answer was clicked (a plain click, same tab). */
  onLinkClick: () => void;
}

export default function AssistantMessage({
  entry,
  canRetry,
  onRetry,
  onLinkClick,
}: AssistantMessageProps) {
  const t = useTranslations('assistant');

  if (entry.role === 'user') {
    return (
      <li className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl bg-sky-600 px-3.5 py-2 text-sm leading-relaxed text-white">
          <span className="sr-only">{t('you')}: </span>
          <p dir="auto" className={TEXT}>
            {entry.text}
          </p>
        </div>
      </li>
    );
  }

  if (entry.role === 'assistant') {
    return (
      <li className="flex justify-start">
        <div className="max-w-[90%] rounded-2xl bg-gray-100 px-3.5 py-2.5 text-sm leading-relaxed text-gray-800">
          <span className="sr-only">{t('assistant')}: </span>
          <p dir="auto" className={TEXT}>
            <AssistantAnswerText
              text={entry.text}
              links={entry.links}
              onLinkClick={onLinkClick}
            />
          </p>
        </div>
      </li>
    );
  }

  return (
    <li className="flex justify-start">
      <div className="max-w-[90%] rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm leading-relaxed text-red-800">
        <span className="sr-only">{t('assistant')}: </span>
        <p dir="auto" className={TEXT}>
          {entry.failure === 'assistant_error' && entry.text ? (
            <AssistantAnswerText text={entry.text} />
          ) : (
            t('unavailable')
          )}
        </p>
        {canRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 transition-colors hover:bg-red-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
          >
            <RotateCcw size={14} aria-hidden="true" />
            {t('retry')}
          </button>
        )}
      </div>
    </li>
  );
}

export function AssistantWriting() {
  const t = useTranslations('assistant');

  return (
    <li className="flex justify-start" role="status">
      <div className="flex items-center gap-2 rounded-2xl bg-gray-100 px-3.5 py-2.5 text-sm text-gray-500">
        <span className="flex items-center gap-1" aria-hidden="true">
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400" />
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400 [animation-delay:150ms]" />
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400 [animation-delay:300ms]" />
        </span>
        {t('writing')}
      </div>
    </li>
  );
}
