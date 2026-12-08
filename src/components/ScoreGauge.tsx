export function ScoreGauge({ score, grade }: { score: number; grade: string }) {
  const clamped = Math.max(0, Math.min(100, score));
  const radius = 64;
  const circumference = Math.PI * radius;
  const strokeDashoffset = circumference - (clamped / 100) * circumference;

  const color =
    clamped >= 70
      ? "#008751"
      : clamped >= 50
      ? "#B45309"
      : "#E4002B";

  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 160 96" className="w-44 h-28" role="img" aria-label={`Compliance score ${clamped}%`}>
        <path
          d="M 16 80 A 64 64 0 0 1 144 80"
          fill="none"
          stroke="#E6F2EB"
          strokeWidth="12"
          strokeLinecap="round"
        />
        <path
          d="M 16 80 A 64 64 0 0 1 144 80"
          fill="none"
          stroke={color}
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          style={{ transition: "stroke-dashoffset 350ms ease" }}
        />
        <text
          x="80"
          y="68"
          textAnchor="middle"
          className="fill-[#0A2E1A] font-mono text-2xl font-semibold tabular-nums"
        >
          {clamped}%
        </text>
      </svg>
      <p className="mt-1 text-sm font-semibold" style={{ color }}>
        {grade}
      </p>
    </div>
  );
}
