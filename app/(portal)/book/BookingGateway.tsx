"use client";

import { useRouter } from "next/navigation";
import { ArrowRight, Check, LockKeyhole, Sparkles, Trophy } from "lucide-react";
import styles from "./bookingPortal.module.css";

type Props = { childId: string; competitionEligible: boolean; isSwitchingChild: boolean };

export default function BookingGateway({ childId, competitionEligible, isSwitchingChild }: Props) {
  const router = useRouter();
  return (
    <div className={styles.programmes}>
      <article className={styles.card + " " + styles.recreational}>
        <div className={styles.cardTop}><span className={styles.programmeIcon}><Sparkles size={25} aria-hidden="true" /></span><span className={styles.tag}>All levels welcome</span><div className={styles.programmeHeading}><p className={styles.academy}>Multi-Sports Academy</p><h3>Recreational gymnastics</h3></div></div>
        <div className={styles.cardBody}>
          <p className={styles.description}>A fun, structured introduction to gymnastics, with space to learn, grow and enjoy the sport.</p>
          <ul className={styles.features}>
            <li><Check size={17} aria-hidden="true" />Build confidence and basic gymnastics skills</li>
            <li><Check size={17} aria-hidden="true" />Learn using gymnastics apparatus</li>
            <li><Check size={17} aria-hidden="true" />Work towards B.A.G.A. badges</li>
          </ul>
        </div>
        <div className={styles.cardFooter}><p>Choose from the available class days and times.</p><button type="button" disabled={isSwitchingChild} onClick={() => router.push("/book/recreational?childId=" + encodeURIComponent(childId))} className={styles.cta}>Explore recreational classes<ArrowRight size={18} aria-hidden="true" /></button></div>
      </article>
      <article className={styles.card + " " + styles.competition}>
        <div className={styles.cardTop}><span className={styles.programmeIcon}><Trophy size={25} aria-hidden="true" /></span><span className={styles.tag}>{competitionEligible ? <Check size={14} aria-hidden="true" /> : <LockKeyhole size={14} aria-hidden="true" />}{competitionEligible ? "Invited to book" : "By invitation"}</span><div className={styles.programmeHeading}><p className={styles.academy}>Eagle Gymnastics Academy</p><h3>Competition gymnastics</h3></div></div>
        <div className={styles.cardBody}>
          <p className={styles.description}>Focused training for gymnasts ready to develop their skills and progress towards competitive gymnastics.</p>
          <ul className={styles.features}>
            <li><Check size={17} aria-hidden="true" />Progress from the recreational programme</li>
            <li><Check size={17} aria-hidden="true" />Develop ability, commitment and potential</li>
            <li><Check size={17} aria-hidden="true" />Selected by our coaching team</li>
          </ul>
        </div>
        <div className={styles.cardFooter}>
          <p>{competitionEligible ? "Your child is invited to book competition classes." : "Booking opens once your child has been invited by a coach."}</p>
          <button type="button" disabled={!competitionEligible || isSwitchingChild} onClick={() => router.push("/book/competition?childId=" + encodeURIComponent(childId))} className={styles.cta}>{competitionEligible ? "Explore competition classes" : "Invitation required"}{competitionEligible ? <ArrowRight size={18} aria-hidden="true" /> : <LockKeyhole size={17} aria-hidden="true" />}</button>
        </div>
      </article>
    </div>
  );
}
