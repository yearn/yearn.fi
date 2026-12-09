import {
  Disclosure,
  DisclosureButton,
  DisclosurePanel,
  Listbox,
  ListboxButton,
  ListboxOption,
  ListboxOptions,
  Popover,
  PopoverButton,
  PopoverPanel
} from '@headlessui/react'
import { useThemePreference } from '@hooks/useThemePreference'
import { toolbarButtonClassName } from '@shared/components/toolbarButtonStyles'
import { IconCheck } from '@shared/icons/IconCheck'
import { IconChevron } from '@shared/icons/IconChevron'
import { cl } from '@shared/utils'
import { getDropdownStyles } from '@yearn/site-header/DropdownPanel'
import type { ReactNode } from 'react'

type TPortfolioOptionGroup<TValue extends string> = {
  label?: string
  options: { value: TValue; label: ReactNode }[]
}

type TPortfolioDropdownProps<TValue extends string> = {
  label: string
  ariaLabel?: string
  value: TValue
  onChange: (value: TValue) => void
  groups: TPortfolioOptionGroup<TValue>[]
  align?: 'start' | 'end'
  buttonClassName?: string
  variant?: 'action' | 'field'
}

const dropdownPanelClassName =
  'z-100 flex max-h-72 w-max min-w-(--button-width) max-w-[min(18rem,calc(100vw-2rem))]! flex-col gap-3 overflow-auto shadow-xl outline-none scrollbar-themed'
const dropdownChevronClassName =
  'size-4 shrink-0 transition-transform motion-reduce:transition-none group-data-open:rotate-180'
export const portfolioFieldButtonClassName =
  'flex h-11 cursor-pointer items-center rounded-md border border-border bg-app text-sm text-text-primary hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-primary'

export function PortfolioDropdown<TValue extends string>({
  label,
  ariaLabel,
  value,
  onChange,
  groups,
  align = 'end',
  buttonClassName = 'max-w-52',
  variant = 'action'
}: TPortfolioDropdownProps<TValue>) {
  const isDark = useThemePreference() !== 'light'
  const styles = getDropdownStyles(isDark)
  const isField = variant === 'field'

  return (
    <Listbox value={value} onChange={onChange}>
      <ListboxButton
        aria-label={ariaLabel}
        className={cl(
          'group min-w-0 gap-2',
          isField ? cl(portfolioFieldButtonClassName, 'justify-between px-3') : cl(toolbarButtonClassName, 'px-4'),
          buttonClassName
        )}
      >
        <span className="min-w-0 truncate">{label}</span>
        <IconChevron className={dropdownChevronClassName} />
      </ListboxButton>
      <ListboxOptions
        anchor={{ to: `bottom ${align}`, gap: 8, padding: 16 }}
        modal={false}
        className={cl(dropdownPanelClassName, styles.panel)}
      >
        {groups.map(({ label: group, options }) => (
          <div key={group ?? 'ungrouped'} role={group ? 'group' : undefined} aria-label={group}>
            {group ? (
              <p aria-hidden="true" className={cl('mb-3', styles.heading)}>
                {group}
              </p>
            ) : null}
            {options.map((option) => (
              <ListboxOption
                key={option.value}
                value={option.value}
                className={cl(
                  'group cursor-pointer justify-between gap-2',
                  styles.item,
                  isDark ? 'data-focus:bg-white/10' : 'data-focus:bg-neutral-100'
                )}
              >
                <span
                  className={cl(
                    'min-w-0 wrap-anywhere pl-1',
                    isField || option.value === value ? styles.itemLabel : 'text-sm font-normal text-text-secondary'
                  )}
                >
                  {option.label}
                </span>
                {isField ? (
                  <IconCheck
                    className="invisible size-4 shrink-0 text-primary group-data-selected:visible"
                    aria-hidden="true"
                  />
                ) : null}
              </ListboxOption>
            ))}
          </div>
        ))}
      </ListboxOptions>
    </Listbox>
  )
}

type TPortfolioSelectionDropdownProps = Pick<
  TPortfolioDropdownProps<string>,
  'label' | 'ariaLabel' | 'value' | 'onChange'
> & {
  groups: (TPortfolioOptionGroup<string> & { defaultOpen?: boolean })[]
}

export function PortfolioSelectionDropdown({
  label,
  ariaLabel,
  value,
  onChange,
  groups
}: TPortfolioSelectionDropdownProps) {
  const isDark = useThemePreference() !== 'light'
  const styles = getDropdownStyles(isDark)
  const optionClassName = cl(
    'w-full cursor-pointer justify-between gap-2 text-left focus-visible:outline-2 focus-visible:outline-primary',
    styles.item
  )

  return (
    <Popover>
      <PopoverButton
        aria-label={ariaLabel}
        className={cl(toolbarButtonClassName, 'group min-w-0 gap-2 px-4', value === '' ? 'max-w-72' : 'max-w-52')}
      >
        <span className="min-w-0 truncate">{label}</span>
        <IconChevron className={dropdownChevronClassName} />
      </PopoverButton>
      <PopoverPanel
        anchor={{ to: 'bottom start', gap: 8, padding: 16 }}
        focus
        className={cl(dropdownPanelClassName, 'rounded-lg border border-border bg-surface p-4')}
      >
        {({ close }) => (
          <>
            {groups.map((group) => {
              const options = group.options.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={option.value === value}
                  className={optionClassName}
                  onClick={() => {
                    onChange(option.value)
                    close()
                  }}
                >
                  <span className={cl('min-w-0 wrap-anywhere pl-1', styles.itemLabel)}>{option.label}</span>
                  <IconCheck
                    className={cl('size-4 shrink-0 text-primary', { invisible: option.value !== value })}
                    aria-hidden="true"
                  />
                </button>
              ))

              return group.label ? (
                <Disclosure
                  key={`${group.label}:${group.defaultOpen ?? false}`}
                  as="div"
                  role="group"
                  aria-label={group.label}
                  defaultOpen={group.defaultOpen}
                  className="border-t border-border pt-1 first:border-t-0 first:pt-0"
                >
                  <DisclosureButton
                    className={cl('group', optionClassName, isDark ? 'text-neutral-400' : 'text-neutral-600')}
                  >
                    <span className="pl-1 text-sm font-semibold">{group.label}</span>
                    <IconChevron className={dropdownChevronClassName} aria-hidden="true" />
                  </DisclosureButton>
                  <DisclosurePanel className="pl-3">{options}</DisclosurePanel>
                </Disclosure>
              ) : (
                <div key="ungrouped">{options}</div>
              )
            })}
          </>
        )}
      </PopoverPanel>
    </Popover>
  )
}
