// Modal/toast legacy adalah anak langsung <body> (bukan di dalam .view-panel). Di dalam panel (wadah space-y-*)
// elemen fixed ikut mendapat margin atas dari selektor Tailwind, jadi posisinya bergeser. Render lewat portal.
import { createPortal } from 'react-dom';

export default function BodyPortal({ children }) {
  return createPortal(children, document.body);
}
