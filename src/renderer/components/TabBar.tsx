import {
  TrophyIcon,
  HourglassIcon,
  SwordsIcon,
  GemIcon,
  CompareIcon,
  GlobeIcon,
  UsersIcon,
  SettingsIcon,
} from "../../shared/ui/icons";
import { NavLink } from "react-router-dom";
import type { LcuStatus, UpdateInfo } from "../lib/types";
import { useLiveGame } from "../hooks/useLiveGame";

const tabs: { to: string; label: string }[] = [
  { to: "/", label: "Overview" },
  { to: "/matches", label: "Matches" },
  { to: "/champions", label: "Champions" },
  { to: "/augments", label: "Augments" },
  { to: "/compare", label: "Compare" },
  { to: "/community", label: "Community" },
  { to: "/friends", label: "Friends" },
  { to: "/settings", label: "Settings" },
];

const statusColors: Record<LcuStatus, string> = {
  connected: "bg-lol-win",
  connecting: "bg-amber-400",
  disconnected: "bg-lol-loss",
};

const statusLabels: Record<LcuStatus, string> = {
  connected: "Connected to client",
  connecting: "Connecting...",
  disconnected: "Disconnected",
};

const icons = [
  TrophyIcon,
  HourglassIcon,
  SwordsIcon,
  GemIcon,
  CompareIcon,
  GlobeIcon,
  UsersIcon,
  SettingsIcon,
];
export default function TabBar({
  status,
  update,
  onShowUpdate,
}: {
  status: LcuStatus;
  update: UpdateInfo | null;
  onShowUpdate: () => void;
}) {
  const live = useLiveGame();
  return (
    <nav className="tracker-rail" aria-label="Tracker">
      {live?.inGame && (
        <NavLink className="in-game" title="In game" to="/live">
          <GemIcon />
          <span>In game</span>
        </NavLink>
      )}
      {tabs.map((tab, i) => {
        const Icon = icons[i];
        const label = ({ 0: "Personal", 2: "Stats", 5: "Social" } as Record<number, string>)[i];
        return (
          <div key={tab.to} className={tab.to === "/settings" ? "rail-settings" : ""}>
            {label && <small>{label}</small>}
            <NavLink title={tab.label} aria-label={tab.label} to={tab.to} end={tab.to === "/"}>
              <Icon aria-hidden="true" />
              <span>{tab.label}</span>
            </NavLink>
          </div>
        );
      })}
      <div className="rail-status">
        {update?.hasUpdate && (
          <button
            onClick={onShowUpdate}
            className="text-xs text-lol-gold hover:text-lol-gold-light transition-colors cursor-pointer"
          >
            <span title={"v" + update.latest + " available"}>Update</span>
          </button>
        )}
        <span
          className="flex items-center gap-1.5 text-xs text-lol-text"
          title={statusLabels[status]}
        >
          <span className={`w-[7px] h-[7px] rounded-full ${statusColors[status]}`} />
          <span className="status-label">{statusLabels[status]}</span>
        </span>
      </div>
    </nav>
  );
}
