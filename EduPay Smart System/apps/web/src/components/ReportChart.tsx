import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
type Props = { kind: "monthly"; data: Array<{period:string; revenue:number; expenses:number; profitLoss:number}> }
  | { kind: "departments"; data: Array<{department:string; total:number}> };
export default function ReportChart({kind, data}: Props) {
  if (kind === "monthly") return (
<div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data}>
                <defs>
                  <linearGradient id="revenueGlow" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#22d3ee" stopOpacity={0.45} />
                    <stop offset="95%" stopColor="#22d3ee" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="profitGlow" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.45} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(148,163,184,0.16)" vertical={false} />
                <XAxis dataKey="period" stroke="#94a3b8" />
                <YAxis stroke="#94a3b8" />
                <Tooltip contentStyle={{ background: "#020617", border: "1px solid rgba(148,163,184,0.18)", borderRadius: 16 }} />
                <Area type="monotone" dataKey="revenue" stroke="#22d3ee" fill="url(#revenueGlow)" strokeWidth={3} />
                <Area type="monotone" dataKey="profitLoss" stroke="#10b981" fill="url(#profitGlow)" strokeWidth={3} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
  );
  return (
<div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} layout="vertical" margin={{ left: 24 }}>
                <CartesianGrid stroke="rgba(148,163,184,0.16)" horizontal={false} />
                <XAxis type="number" stroke="#94a3b8" />
                <YAxis type="category" dataKey="department" stroke="#94a3b8" width={120} />
                <Tooltip contentStyle={{ background: "#020617", border: "1px solid rgba(148,163,184,0.18)", borderRadius: 16 }} />
                <Bar dataKey="total" radius={[0, 14, 14, 0]} fill="#38bdf8" />
              </BarChart>
            </ResponsiveContainer>
          </div>
  );
}
