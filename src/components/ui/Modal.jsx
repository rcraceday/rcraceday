export default function Modal({ open, onClose, title, children, ariaLabelledby = "modal-title" }) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={ariaLabelledby}
    >
      <button
        type="button"
        className="absolute inset-0 bg-black/45 border-0 cursor-default"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onClose}
      />
      <div className="relative z-10 box-border w-full max-w-md max-h-[min(90vh,32rem)] overflow-y-auto rounded-xl bg-white shadow-xl p-5">
        <div className="flex justify-between items-start gap-3 mb-4">
          <h2 id={ariaLabelledby} className="text-lg font-semibold leading-snug m-0 pr-2">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 text-gray-500 hover:text-gray-700 dark:text-gray-300 dark:hover:text-white text-xl leading-none p-1 -m-1 min-w-[2.75rem] min-h-[2.75rem] flex items-center justify-center"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        {children}
      </div>
    </div>
  );
}