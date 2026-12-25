'use client';

import type { ReactNode } from 'react';
import { VenuePhoto, useVenuePhoto } from '@/components/media/PlayerPhoto';
import TeamCrest from '@/components/media/TeamCrest';
import { FRANCHISE_BY_ID } from '@/data/franchises';
import { fixtureTitle } from './FixtureList';
import { ordinal } from './format';
import type { FixtureView, FormMark, HeadToHead, VenueFacts } from './types';

function Side({ teamId, hint, align }: { teamId: string | null; hint?: string; align: 'left' | 'right' }) {
  const team = teamId ? FRANCHISE_BY_ID[teamId] : undefined;
  return (
    <div className={`flex min-w-0 flex-1 items-center gap-2.5 ${align === 'right' ? 'flex-row-reverse text-right' : ''}`}>
      {teamId && team ? <TeamCrest teamId={teamId} className="h-12 w-12 sm:h-16 sm:w-16" /> : <span aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-dashed border-line text-muted">?</span>}
      <div className="min-w-0">
        <p className="display line-clamp-2 text-2xl font-bold leading-none sm:text-3xl">{team ? <><span className="sm:hidden">{team.code}</span><span className="hidden sm:inline">{team.name}</span></> : 'To be decided'}</p>
        <p className="truncate text-xs text-muted">{team ? (align === 'left' ? 'Home' : 'Away') : hint}</p>
      </div>
    </div>
  );
}

/** Venue photograph with the fixture laid over it. Buttons go in as children. */
export function NextMatchCard({ fixture, venue, eyebrow, children }: { fixture: FixtureView; venue?: VenueFacts; eyebrow?: string; children?: ReactNode }) {
  const photo = useVenuePhoto(fixture.venueSlug);
  return (
    <section aria-label={`${fixtureTitle(fixture)} preview`} className="glass overflow-hidden rounded-3xl">
      <div className="relative">
        <VenuePhoto venueSlug={fixture.venueSlug} name={fixture.venueName} className="h-36 w-full sm:h-48" />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-[#0a101e] via-[#0a101e]/55 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 px-4 pb-2">
          <div className="min-w-0">
            <p className="display text-sm font-semibold uppercase tracking-[0.25em] text-gold">{eyebrow ?? 'Next match'} · {fixtureTitle(fixture)}</p>
            <p className="truncate text-sm">{fixture.venueName}{fixture.city ? `, ${fixture.city}` : ''}</p>
          </div>
          {fixture.involvesUser && <span className="mb-1 shrink-0 rounded bg-gold px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-ink">Your match</span>}
        </div>
      </div>
      <div className="p-4">
        <div className="flex items-center gap-3">
          <Side teamId={fixture.homeId} hint={fixture.homeHint} align="left" />
          <span className="display shrink-0 text-xl font-semibold text-muted">v</span>
          <Side teamId={fixture.awayId} hint={fixture.awayHint} align="right" />
        </div>
        {venue && (
          <>
            <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {venue.facts.map((fact) => (
                <div key={fact.label} className="rounded-xl bg-white/[0.05] px-3 py-2">
                  <dt className="text-[10px] uppercase tracking-widest text-muted">{fact.label}</dt>
                  <dd className="num text-xl font-semibold leading-tight">{fact.value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-sm text-muted">{venue.pitch}</p>
          </>
        )}
        {children && <div className="mt-4">{children}</div>}
        {photo.credit && (
          <p className="mt-3 truncate text-[11px] text-muted">
            Photo: {photo.creditUrl ? <a href={photo.creditUrl} target="_blank" rel="noreferrer" className="underline">{photo.credit}</a> : photo.credit}
          </p>
        )}
      </div>
    </section>
  );
}

const FORM_STYLE: Record<FormMark, string> = { W: 'bg-go/20 text-go', L: 'bg-stop/20 text-stop', T: 'bg-white/10 text-muted' };
const FORM_WORD: Record<FormMark, string> = { W: 'won', L: 'lost', T: 'tied' };

export function FormStrip({ form }: { form: FormMark[] }) {
  if (form.length === 0) return <span className="text-sm text-muted">No matches yet</span>;
  return (
    <span className="flex gap-1">
      {form.slice(-5).map((mark, i) => (
        <span key={i} className={`num flex h-6 w-6 items-center justify-center rounded text-xs font-bold ${FORM_STYLE[mark]}`}>
          <span aria-hidden>{mark}</span><span className="sr-only">{FORM_WORD[mark]}</span>
        </span>
      ))}
    </span>
  );
}

interface PreMatchFactsProps {
  homeId: string;
  awayId: string;
  headToHead: HeadToHead;
  form: Record<string, FormMark[]>;
  /** League position of each side, 1-based. */
  position: Record<string, number>;
}

/** Head to head this season and recent form, side by side. */
export function PreMatchFacts({ homeId, awayId, headToHead, form, position }: PreMatchFactsProps) {
  const sides = [homeId, awayId];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <section className="rounded-2xl bg-white/[0.04] p-3">
        <h3 className="display text-sm font-semibold uppercase tracking-widest text-muted">Head to head this season</h3>
        {headToHead.played === 0 ? (
          <p className="mt-2 text-sm text-muted">First meeting of the season.</p>
        ) : (
          <>
            <p className="num mt-1 flex items-center gap-3 text-3xl font-bold">
              <span className="flex items-center gap-1.5"><TeamCrest teamId={homeId} className="h-7 w-7" />{headToHead.homeWins}</span>
              <span className="text-base font-normal text-muted">–</span>
              <span className="flex items-center gap-1.5">{headToHead.awayWins}<TeamCrest teamId={awayId} className="h-7 w-7" /></span>
            </p>
            {headToHead.last && <p className="mt-1 text-sm text-muted">Last time: {headToHead.last}</p>}
          </>
        )}
      </section>
      <section className="rounded-2xl bg-white/[0.04] p-3">
        <h3 className="display text-sm font-semibold uppercase tracking-widest text-muted">Form and table position</h3>
        <ul className="mt-2 space-y-2">
          {sides.map((teamId) => (
            <li key={teamId} className="flex items-center gap-2">
              <TeamCrest teamId={teamId} className="h-7 w-7" />
              <span className="display w-14 text-lg font-semibold">{FRANCHISE_BY_ID[teamId]?.code}</span>
              <FormStrip form={form[teamId] ?? []} />
              {position[teamId] ? <span className="num ml-auto whitespace-nowrap text-sm text-muted">{ordinal(position[teamId])}</span> : null}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
