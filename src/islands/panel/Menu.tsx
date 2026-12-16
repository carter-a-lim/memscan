import menuCss from "./menu.css?inline";
import { TABS, type MenuTab } from "./state";
import { injectStyles } from "./style";
import { Todo } from "./parts";

injectStyles("menu", menuCss);

export function Menu({ tab, onTab }: { tab: MenuTab; onTab: (tab: MenuTab) => void }) {
  return (
    <>
      <div className="pnl-tabs" role="tablist" aria-label="Menu">
        {TABS.map((item) => (
          <button
            key={item.id}
            role="tab"
            id={`pnl-tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`pnl-panel-${item.id}`}
            tabIndex={tab === item.id ? 0 : -1}
            className="pnl-tab"
            type="button"
            onClick={() => onTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="pnl-tabpanel" role="tabpanel" id={`pnl-panel-${tab}`} aria-labelledby={`pnl-tab-${tab}`} tabIndex={0}>
        <Todo note={`the ${tab} tab`} />
      </div>
    </>
  );
}
