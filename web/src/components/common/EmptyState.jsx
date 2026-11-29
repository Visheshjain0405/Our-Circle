import React from 'react';

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className = '',
}) {
  return (
    <div className={`flex flex-col items-center justify-center p-8 text-center ${className}`}>
      {Icon && (
        <div className="w-14 h-14 rounded-2xl bg-circle-primary-light text-circle-primary flex items-center justify-center mb-4 shadow-sm">
          <Icon className="w-7 h-7" />
        </div>
      )}
      {title && <h3 className="text-base font-semibold text-circle-text-primary mb-1">{title}</h3>}
      {description && (
        <p className="text-xs text-circle-text-secondary max-w-xs mb-5 leading-relaxed">
          {description}
        </p>
      )}
      {action}
    </div>
  );
}
