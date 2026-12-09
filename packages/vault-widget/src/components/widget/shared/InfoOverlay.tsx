import { CloseIcon } from '@yearn/vault-widget/icons'
import { Button } from '@yearn/vault-widget/internal/components/shared/Button'
import { cl } from '@yearn/vault-widget/internal/utils/index'
import type { FC, ReactNode } from 'react'

interface InfoOverlayProps {
  isOpen: boolean
  onClose: () => void
  title: string
  children: ReactNode
  hideButton?: boolean
  disableMotion?: boolean
}

export const InfoOverlay: FC<InfoOverlayProps> = ({
  isOpen,
  onClose,
  title,
  children,
  hideButton,
  disableMotion = false
}) => {
  const backdropMotionClass = disableMotion ? 'transition-none' : 'transition-opacity duration-200'
  const panelMotionClass = disableMotion ? 'transition-none' : 'transition-all duration-300 ease-out'
  const closedPanelState = disableMotion ? 'opacity-0 translate-x-0' : 'opacity-0 translate-x-4'

  return (
    <div
      className="absolute z-50"
      style={{
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        pointerEvents: isOpen ? 'auto' : 'none'
      }}
    >
      {/* Semi-transparent backdrop with fade animation */}
      <div
        className={cl(
          'absolute inset-0 bg-black/5 rounded-lg',
          backdropMotionClass,
          isOpen ? 'opacity-100' : 'opacity-0'
        )}
        onClick={onClose}
      />
      {/* Overlay content with slide from right animation */}
      <div
        className={cl(
          'absolute inset-0 bg-surface rounded-lg flex flex-col',
          panelMotionClass,
          isOpen ? 'opacity-100 translate-x-0' : closedPanelState
        )}
      >
        {/* Close button */}
        <button
          onClick={onClose}
          aria-label="Close information"
          className="absolute top-4 right-4 z-10 flex size-7 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-secondary"
          type="button"
        >
          <CloseIcon />
        </button>

        {/* Content */}
        <div className="flex-1 flex flex-col p-6 min-h-0">
          <h3 className="text-lg font-semibold text-text-primary mb-4 shrink-0">{title}</h3>
          <div className="flex-1 overflow-y-auto min-h-0 overscroll-contain">{children}</div>
          {!hideButton && (
            <div className="mt-6 shrink-0">
              <Button
                onClick={onClose}
                variant="filled"
                className="w-full"
                classNameOverride="yearn--button--nextgen w-full"
              >
                Got it
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
