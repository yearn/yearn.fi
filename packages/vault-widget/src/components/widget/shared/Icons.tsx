import type { FC } from 'react'

interface IconProps {
  className?: string
}

export const CloseIcon: FC<IconProps> = ({ className }) => (
  <svg
    aria-hidden="true"
    className={className}
    width="16"
    height="16"
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    strokeWidth="2"
  >
    <path d="m6 6 12 12M18 6 6 18" strokeLinecap="round" />
  </svg>
)
