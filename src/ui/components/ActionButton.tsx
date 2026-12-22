import type { ButtonHTMLAttributes, ReactNode } from 'react';

export interface ActionButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  icon?: ReactNode;
}

// Clay orange action accent is reserved strictly for the single main action on a screen.
export function ActionButton({
  label,
  icon,
  className,
  type = 'button',
  ...props
}: ActionButtonProps) {
  const classes = className ? `action-button tactile-press ${className}` : 'action-button tactile-press';
  return (
    <button type={type} className={classes} {...props}>
      {icon ? <span className="action-button-icon" aria-hidden="true">{icon}</span> : null}
      <span>{label}</span>
    </button>
  );
}
