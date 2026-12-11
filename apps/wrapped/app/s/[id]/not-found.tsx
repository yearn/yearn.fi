import { SharedRecapPage } from '@wrapped/components/SharedProfile'
import '@wrapped/app/shared-profile.css'

export default function NotFound() {
  return <SharedRecapPage card={null} message="This share link couldn’t be found." />
}
