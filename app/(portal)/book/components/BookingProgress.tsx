import { Check } from "lucide-react";
import styles from "./bookingProgress.module.css";

const steps = [
  { title: "Choose a programme", detail: "Find the right fit" },
  { title: "Pick your classes", detail: "Explore available times" },
  { title: "Review and book", detail: "Check your classes and price" },
];

export default function BookingProgress({ step }: { step: 1 | 2 | 3 }) {
  return <ol className={styles.steps} aria-label="Booking progress">
    {steps.map((item, index) => {
      const number = index + 1;
      return <li key={item.title} aria-current={number === step ? "step" : undefined} data-complete={number < step || undefined}>
        <span className={styles.marker} aria-hidden="true">{number < step ? <Check size={16} /> : number}</span>
        <div><strong>{item.title}</strong><small>{item.detail}</small></div>
      </li>;
    })}
  </ol>;
}
