export function Logo({ small }: { small?: boolean }) {
  return <div className="flex items-center gap-2.5 select-none" aria-label="DAYFLOW">
    <svg width={small ? 22 : 26} height={small ? 22 : 26} viewBox="0 0 512 512" aria-hidden><rect width="512" height="512" rx="120" className="fill-ink-50" /><path d="M150 150h110c70 0 112 48 112 106s-42 106-112 106H150z" fill="none" className="stroke-ink-950" strokeWidth="38" strokeLinejoin="round" /><path d="M150 256h120" className="stroke-ink-950" strokeWidth="38" strokeLinecap="round" /></svg>
    <span className={small ? 'text-[13px] font-semibold tracking-[0.28em] text-ink-50' : 'text-[15px] font-semibold tracking-[0.32em] text-ink-50'}>DAYFLOW</span>
  </div>
}
