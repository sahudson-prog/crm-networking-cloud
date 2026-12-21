import type { ReactNode } from "react";
import { Button } from "./Button";
import type { IconName } from "./Icon";
import { OperationStatus } from "./OperationStatus";
import type { OperationState } from "../../lib/operationState";

type PanelProps = {
  title: string;
  icon?: ReactNode;
  caption?: ReactNode;
  titleAccessory?: ReactNode;
  action?: {
    label: string;
    icon: IconName;
  };
  headerAction?: ReactNode;
  children: ReactNode;
  className?: string;
  status?: OperationState;
};

export function Panel({ title, icon, caption, titleAccessory, action, headerAction, children, className = "", status }: PanelProps) {
  const heading = <h2 className="panel-title">{icon}{title}{status ? <OperationStatus label={title} {...status} /> : null}</h2>;
  return (
    <section className={`panel ${className}`}>
      <div className="panel-header">
        <div>
          {titleAccessory ? <div className="panel-title-line">{heading}{titleAccessory}</div> : heading}
          {caption ? <span className="panel-caption">{caption}</span> : null}
        </div>
        {headerAction ?? (action ? <Button icon={action.icon} square aria-label={action.label} /> : null)}
      </div>
      {children}
    </section>
  );
}
