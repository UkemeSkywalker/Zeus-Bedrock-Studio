type P = { size?: number };
const base = (size = 18) => ({
  width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
  strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const,
});
export const PlusCircle = ({ size }: P) => (<svg {...base(size)}><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></svg>);
export const ChatIcon = ({ size }: P) => (<svg {...base(size)}><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" /></svg>);
export const ImageIcon = ({ size }: P) => (<svg {...base(size)}><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="1.8" /><path d="m21 16-5-5-9 9" /></svg>);
export const SendIcon = ({ size }: P) => (<svg {...base(size)}><path d="M22 2 11 13" /><path d="M22 2 15 22l-4-9-9-4 20-7Z" /></svg>);
export const Trash = ({ size }: P) => (<svg {...base(size)}><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>);
export const Arrow = ({ size }: P) => (<svg {...base(size)}><path d="M7 17 17 7M8 7h9v9" /></svg>);
export const Sparkle = ({ size }: P) => (<svg {...base(size)} fill="currentColor" stroke="none"><path d="M12 2c.6 4.6 2.8 6.9 7.4 7.5-4.6.6-6.8 2.9-7.4 7.5-.6-4.6-2.8-6.9-7.4-7.5C9.2 8.9 11.4 6.6 12 2Z" /></svg>);
export const Menu = ({ size }: P) => (<svg {...base(size)}><path d="M4 7h16M4 12h16M4 17h16" /></svg>);
export const Download = ({ size }: P) => (<svg {...base(size)}><path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" /></svg>);
