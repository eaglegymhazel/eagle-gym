'use client'

import { useEffect, useId, useMemo, useState } from 'react'
import styles from '../account.module.css'
import AccountDialog from '@/components/AccountDialog'
import { Pencil, Trash2, ChevronRight, ChevronDown, CheckCircle2, Circle, UserRound, HeartPulse, Award } from 'lucide-react'
import dialogStyles from '@/components/subscriptionManagement.module.css'
import { hasCompletedBadgeSkills } from '@/lib/badgeCompletion'

type ChildSummary = {
  id: string
  firstName: string | null
  lastName: string | null
  dateOfBirth: string | null
  photoConsent: boolean | null
  pickedUp: string | null
  competitionEligible: boolean | null
}

type MedicalInformationRow = {
  childId: string
  medicalConditions: string | null
  medications: string | null
  disabilities: string | null
  behaviouralConditions: string | null
  allergies: string | null
  dietaryNeeds: string | null
  doctorName: string | null
  surgeryAddress: string | null
  surgeryTelephone: string | null
}

type ChildBadgeSkill = {
  id: string
  name: string
  description: string | null
  sortOrder: number
  completedAt: string | null
}

type ChildAssignedBadge = {
  assignmentId: string
  badgeId: string
  name: string
  description: string | null
  category: string | null
  isCompleted: boolean
  completedAt: string | null
  skills: ChildBadgeSkill[]
}

type DetailTab = 'profile' | 'medical' | 'badges'
type MobileSection = DetailTab

type EditableProfile = {
  firstName: string
  lastName: string
  dateOfBirth: string
  photoConsent: boolean
  mayLeaveUnattended: boolean
}

type EditableMedical = {
  medicalConditions: string
  medications: string
  disabilities: string
  behaviouralConditions: string
  allergies: string
  dietaryNeeds: string
  doctorName: string
  surgeryAddress: string
  surgeryTelephone: string
}

const NAME_PATTERN = /^[A-Za-z]+$/

const toInputValue = (value: string | null | undefined) => value ?? ''

function formatDob(dateOfBirth: string | null) {
  if (!dateOfBirth) {
    return '-'
  }
  const date = new Date(dateOfBirth)
  if (Number.isNaN(date.getTime())) {
    return '-'
  }
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date)
}

function computeAge(dateOfBirth: string | null) {
  if (!dateOfBirth) return null
  const birthDate = new Date(dateOfBirth)
  if (Number.isNaN(birthDate.getTime())) return null
  const today = new Date()
  let age = today.getFullYear() - birthDate.getFullYear()
  const monthDiff = today.getMonth() - birthDate.getMonth()
  const dayDiff = today.getDate() - birthDate.getDate()
  if (monthDiff < 0 || (monthDiff === 0 && dayDiff < 0)) {
    age -= 1
  }
  return age < 0 ? 0 : age
}

function formatBadgeDate(value: string | null) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date)
}

function categoryLabel(category: string | null) {
  return category?.trim() || 'Badge'
}

function mayLeaveUnattended(pickedUp: string | null | undefined) {
  return pickedUp?.trim().toLowerCase() !== 'yes'
}

export default function ChildrenClientPanel({
  childSummaries,
  medicalByChildId,
  badgesByChildId,
  onSelectionChange,
  onActiveChildChange,
  onChildArchived,
}: {
  childSummaries: ChildSummary[]
  medicalByChildId: Record<string, MedicalInformationRow>
  badgesByChildId: Record<string, ChildAssignedBadge[]>
  onSelectionChange?: (isDetail: boolean) => void
  onActiveChildChange?: (childId: string | null) => void
  onChildArchived?: (childId: string) => void
}) {
  const [childRecords, setChildRecords] = useState<ChildSummary[]>(childSummaries)
  const [medicalRecords, setMedicalRecords] =
    useState<Record<string, MedicalInformationRow>>(medicalByChildId)
  const [selectedChildId, setSelectedChildId] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<DetailTab>('profile')
  const mobileSectionId = useId()
  const [activeMobileSection, setActiveMobileSection] = useState<MobileSection | null>('profile')
  const [expandedBadgeId, setExpandedBadgeId] = useState<string | null>(null)
  const [isEditing, setIsEditing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [removeDialogOpen, setRemoveDialogOpen] = useState(false)
  const [isRemoving, setIsRemoving] = useState(false)
  const [removeError, setRemoveError] = useState<string | null>(null)
  const [removeSuccess, setRemoveSuccess] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null)
  const [profileForm, setProfileForm] = useState<EditableProfile>({
    firstName: '',
    lastName: '',
    dateOfBirth: '',
    photoConsent: false,
    mayLeaveUnattended: false,
  })
  const [medicalForm, setMedicalForm] = useState<EditableMedical>({
    medicalConditions: '',
    medications: '',
    disabilities: '',
    behaviouralConditions: '',
    allergies: '',
    dietaryNeeds: '',
    doctorName: '',
    surgeryAddress: '',
    surgeryTelephone: '',
  })
  const [profileErrors, setProfileErrors] = useState<Partial<Record<keyof EditableProfile, string>>>({})
  const selectedChild = useMemo(
    () => childRecords.find((child) => child.id === selectedChildId) ?? null,
    [childRecords, selectedChildId]
  )

  useEffect(() => {
    onSelectionChange?.(!!selectedChildId)
  }, [onSelectionChange, selectedChildId])

  useEffect(() => {
    onActiveChildChange?.(selectedChildId)
  }, [onActiveChildChange, selectedChildId])

  useEffect(() => {
    setExpandedBadgeId(null)
  }, [selectedChildId])

  useEffect(() => {
    setChildRecords(childSummaries)
  }, [childSummaries])

  useEffect(() => {
    setMedicalRecords(medicalByChildId)
  }, [medicalByChildId])

  useEffect(() => {
    if (!selectedChild) {
      setProfileForm({
        firstName: '',
        lastName: '',
        dateOfBirth: '',
        photoConsent: false,
        mayLeaveUnattended: false,
      })
      setMedicalForm({
        medicalConditions: '',
        medications: '',
        disabilities: '',
        behaviouralConditions: '',
        allergies: '',
        dietaryNeeds: '',
        doctorName: '',
        surgeryAddress: '',
        surgeryTelephone: '',
      })
      return
    }

    const medical = medicalRecords[selectedChild.id] ?? null
    setProfileForm({
      firstName: (selectedChild.firstName ?? '').trim(),
      lastName: (selectedChild.lastName ?? '').trim(),
      dateOfBirth: selectedChild.dateOfBirth ?? '',
      photoConsent: selectedChild.photoConsent === true,
      mayLeaveUnattended: mayLeaveUnattended(selectedChild.pickedUp),
    })
    setMedicalForm({
      medicalConditions: toInputValue(medical?.medicalConditions),
      medications: toInputValue(medical?.medications),
      disabilities: toInputValue(medical?.disabilities),
      behaviouralConditions: toInputValue(medical?.behaviouralConditions),
      allergies: toInputValue(medical?.allergies),
      dietaryNeeds: toInputValue(medical?.dietaryNeeds),
      doctorName: toInputValue(medical?.doctorName),
      surgeryAddress: toInputValue(medical?.surgeryAddress),
      surgeryTelephone: toInputValue(medical?.surgeryTelephone),
    })
  }, [medicalRecords, selectedChild])

  if (!selectedChild) {
    return (
      <>
      {removeSuccess ? <p role="status" className={styles.detailSaveSuccess}>{removeSuccess}</p> : null}
      {childRecords.length === 0 ? <p>No children are currently on your account.</p> : null}
      <ul className={styles.childrenList} aria-label="Your children">
        {childRecords.map((child) => {
          const age = computeAge(child.dateOfBirth)
          return (
            <li key={child.id} className={styles.childItem}>
              <button
                type="button"
                className={styles.childButton}
                onClick={() => setSelectedChildId(child.id)}
              >
                <span className={styles.childAvatar} aria-hidden="true">{`${child.firstName?.trim().charAt(0) ?? ''}${child.lastName?.trim().charAt(0) ?? ''}`.toUpperCase()}</span>
                <span className={styles.childCardIdentity}>
                  <span className={styles.childName}>
                    {(child.firstName ?? '').trim() || '-'}{' '}
                    {(child.lastName ?? '').trim()}
                  </span>
                  <span className={styles.childCardAge}>{age === null ? 'Date of birth not provided' : `${age} years old`}</span>
                  </span>
                <ChevronRight size={20} className={styles.childCardChevron} aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ul>
      </>
    )
  }

  const age = computeAge(selectedChild.dateOfBirth)
  const medical = medicalRecords[selectedChild.id] ?? null
  const assignedBadges = badgesByChildId[selectedChild.id] ?? []
  const showEditButton = activeTab === 'profile' || activeTab === 'medical'

  const isRenderable = (value: string | null) => {
    if (!value) return false
    const trimmed = value.trim()
    if (!trimmed) return false
    return trimmed.toLowerCase() !== 'not provided'
  }

  const healthFields = [
    { key: 'medicalConditions', label: 'Medical conditions' },
    { key: 'medications', label: 'Medications' },
    { key: 'disabilities', label: 'Disabilities' },
    { key: 'behaviouralConditions', label: 'Behavioural conditions' },
    { key: 'allergies', label: 'Allergies' },
    { key: 'dietaryNeeds', label: 'Dietary needs' },
  ] as const

  const doctorFields = [
    { key: 'doctorName', label: 'Doctor name' },
    { key: 'surgeryAddress', label: 'Surgery address' },
    { key: 'surgeryTelephone', label: 'Surgery telephone' },
  ] as const

  const renderMedicalFields = (
    fields: readonly { key: keyof MedicalInformationRow; label: string }[]
  ) => {
    const rows = fields
      .map((field) => {
        const value = medical ? medical[field.key] : null
        return isRenderable(value) ? { label: field.label, value } : null
      })
      .filter((row): row is { label: string; value: string } => !!row)

    return rows
  }

  const healthRows = renderMedicalFields(healthFields)
  const doctorRows = renderMedicalFields(doctorFields)
  const hasMedicalData = healthRows.length > 0 || doctorRows.length > 0

  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const todayDate = today.toISOString().slice(0, 10)

  const resetEditingState = () => {
    setIsEditing(false)
    setIsSaving(false)
    setSaveError(null)
    setSaveSuccess(null)
    setProfileErrors({})
  }

  const handleTabChange = (tab: DetailTab) => {
    setActiveTab(tab)
    resetEditingState()
  }

  const handleMobileSectionChange = (section: MobileSection) => {
    const nextSection = activeMobileSection === section ? null : section
    setActiveMobileSection(nextSection)
    resetEditingState()
    if (nextSection) {
      setActiveTab(nextSection)
    }
  }

  const handleToggleEdit = () => {
    if (isEditing) {
      resetEditingState()
      return
    }
    setSaveError(null)
    setSaveSuccess(null)
    setProfileErrors({})
    setIsEditing(true)
  }

  const handleRemoveChild = async () => {
    if (!selectedChild) return
    setIsRemoving(true)
    setRemoveError(null)
    try {
      const response = await fetch('/api/account/children/delete', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ childId: selectedChild.id, confirmDelete: true }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error ?? 'Unable to remove this child.')
      if (result.blocked) {
        throw new Error(result.message ?? 'This child is still booked into classes. Please speak to a coach or admin, or email Eaglegym1@gmail.com.')
      }
      if (result.archived !== true) throw new Error('Removal was not confirmed. Please try again.')
      setRemoveSuccess(`${selectedChild.firstName ?? 'The child'} has been removed from your account.`)
      setChildRecords((current) => current.filter((child) => child.id !== selectedChild.id))
      onChildArchived?.(selectedChild.id)
      setSelectedChildId(null)
      setRemoveDialogOpen(false)
    } catch (error) {
      setRemoveError(error instanceof Error ? error.message : 'Unable to remove this child.')
    } finally {
      setIsRemoving(false)
    }
  }

  const handleProfileChange = (field: keyof EditableProfile, value: string) => {
    if (field === 'photoConsent') {
      return
    }
    let nextValue = value
    if (field === 'firstName' || field === 'lastName') {
      nextValue = value.replace(/[^A-Za-z]/g, '')
    }
    if (field === 'dateOfBirth' && nextValue && nextValue > todayDate) {
      nextValue = todayDate
    }
    setProfileForm((prev) => ({ ...prev, [field]: nextValue }))
    setProfileErrors((prev) => {
      if (!prev[field]) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
  }

  const handleProfileConsentChange = (checked: boolean) => {
    setProfileForm((prev) => ({ ...prev, photoConsent: checked }))
  }

  const handlePickedUpChange = (checked: boolean) => {
    setProfileForm((prev) => ({ ...prev, mayLeaveUnattended: checked }))
  }

  const handleMedicalChange = (field: keyof EditableMedical, value: string) => {
    const nextValue =
      field === 'surgeryTelephone' ? value.replace(/\D/g, '') : value
    setMedicalForm((prev) => ({ ...prev, [field]: nextValue }))
  }

  const saveProfile = async () => {
    const payload = {
      childId: selectedChild.id,
      firstName: profileForm.firstName.trim(),
      lastName: profileForm.lastName.trim(),
      dateOfBirth: profileForm.dateOfBirth,
      photoConsent: profileForm.photoConsent,
      pickedUp: profileForm.mayLeaveUnattended ? 'No' : 'Yes',
    }

    const nextErrors: Partial<Record<keyof EditableProfile, string>> = {}

    if (!payload.firstName) {
      nextErrors.firstName = 'First name is required.'
    } else if (!NAME_PATTERN.test(payload.firstName)) {
      nextErrors.firstName = 'First name can contain letters only.'
    }

    if (!payload.lastName) {
      nextErrors.lastName = 'Last name is required.'
    } else if (!NAME_PATTERN.test(payload.lastName)) {
      nextErrors.lastName = 'Last name can contain letters only.'
    }

    if (!payload.dateOfBirth) {
      nextErrors.dateOfBirth = 'Date of birth is required.'
    } else {
      const parsed = new Date(payload.dateOfBirth)
      if (Number.isNaN(parsed.getTime()) || parsed >= today) {
        nextErrors.dateOfBirth = 'Date of birth must be in the past.'
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setProfileErrors(nextErrors)
      setSaveError('Please correct the highlighted profile fields.')
      setSaveSuccess(null)
      return
    }

    setIsSaving(true)
    setSaveError(null)
    setSaveSuccess(null)
    try {
      const response = await fetch('/api/account/children/update-profile', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (response.status === 401) {
        window.location.href = '/login'
        return
      }
      const json = await response.json()
      if (!response.ok || !json?.ok || !json?.child) {
        throw new Error(json?.error ?? 'Unable to save child profile.')
      }

      setChildRecords((prev) =>
        prev.map((child) =>
          child.id === selectedChild.id
            ? {
                ...child,
                firstName: json.child.firstName ?? null,
                lastName: json.child.lastName ?? null,
                dateOfBirth: json.child.dateOfBirth ?? null,
                photoConsent: json.child.photoConsent ?? null,
                pickedUp: json.child.pickedUp ?? null,
              }
            : child
        )
      )
      setIsEditing(false)
      setSaveSuccess('Child profile saved.')
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to save child profile.')
    } finally {
      setIsSaving(false)
    }
  }

  const saveMedical = async () => {
    const payload = {
      childId: selectedChild.id,
      medicalConditions: medicalForm.medicalConditions,
      medications: medicalForm.medications,
      disabilities: medicalForm.disabilities,
      behaviouralConditions: medicalForm.behaviouralConditions,
      allergies: medicalForm.allergies,
      dietaryNeeds: medicalForm.dietaryNeeds,
      doctorName: medicalForm.doctorName,
      surgeryAddress: medicalForm.surgeryAddress,
      surgeryTelephone: medicalForm.surgeryTelephone,
    }

    setIsSaving(true)
    setSaveError(null)
    setSaveSuccess(null)
    try {
      const response = await fetch('/api/account/children/update-medical', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (response.status === 401) {
        window.location.href = '/login'
        return
      }
      const json = await response.json()
      if (!response.ok || !json?.ok || !json?.medical) {
        throw new Error(json?.error ?? 'Unable to save medical details.')
      }

      setMedicalRecords((prev) => ({
        ...prev,
        [selectedChild.id]: json.medical as MedicalInformationRow,
      }))
      setIsEditing(false)
      setSaveSuccess('Medical information saved.')
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to save medical details.')
    } finally {
      setIsSaving(false)
    }
  }

  const handleSave = async () => {
    if (activeTab === 'profile') {
      await saveProfile()
      return
    }
    if (activeTab === 'medical') {
      await saveMedical()
    }
  }

  const profilePanel = (
    <div className={styles.childCard}>
      <div className={styles.profileRow}>
        <span>First name</span>
        {isEditing ? (
          <div>
            <input
              type="text"
              className={styles.detailInput}
              value={profileForm.firstName}
              onChange={(event) =>
                handleProfileChange('firstName', event.target.value)
              }
            />
            {profileErrors.firstName ? (
              <p className={styles.detailFieldError}>{profileErrors.firstName}</p>
            ) : null}
          </div>
        ) : (
          <span>{(selectedChild.firstName ?? '').trim() || '-'}</span>
        )}
      </div>
      <div className={styles.profileRow}>
        <span>Last name</span>
        {isEditing ? (
          <div>
            <input
              type="text"
              className={styles.detailInput}
              value={profileForm.lastName}
              onChange={(event) =>
                handleProfileChange('lastName', event.target.value)
              }
            />
            {profileErrors.lastName ? (
              <p className={styles.detailFieldError}>{profileErrors.lastName}</p>
            ) : null}
          </div>
        ) : (
          <span>{(selectedChild.lastName ?? '').trim() || '-'}</span>
        )}
      </div>
      <div className={styles.profileRow}>
        <span>Date of birth</span>
        {isEditing ? (
          <div>
            <input
              type="date"
              max={todayDate}
              className={styles.detailInput}
              value={profileForm.dateOfBirth}
              onChange={(event) =>
                handleProfileChange('dateOfBirth', event.target.value)
              }
            />
            {profileErrors.dateOfBirth ? (
              <p className={styles.detailFieldError}>{profileErrors.dateOfBirth}</p>
            ) : null}
          </div>
        ) : (
          <span>{formatDob(selectedChild.dateOfBirth)}</span>
        )}
      </div>
      <div className={styles.profileRow}>
        <span>Age</span>
        <span>{age === null ? '-' : `${age} years`}</span>
      </div>
      <div className={styles.profileRow}>
        <span>Photo consent</span>
        {isEditing ? (
          <label className={styles.profileCheckboxRow}>
            <input
              type="checkbox"
              className={styles.profileCheckboxInput}
              checked={profileForm.photoConsent}
              onChange={(event) =>
                handleProfileConsentChange(event.target.checked)
              }
            />
            <span>Permitted to be photographed for coaching and training purposes</span>
          </label>
        ) : (
          <span
            className={
              selectedChild.photoConsent === true
                ? styles.consentTrue
                : styles.consentFalse
            }
          >
            {selectedChild.photoConsent === true ? "\u2713" : "\u2717"}
          </span>
        )}
      </div>
      <div className={styles.profileRow}>
        <span>May leave unattended</span>
        {isEditing ? (
          <label className={styles.profileCheckboxRow}>
            <input
              type="checkbox"
              className={styles.profileCheckboxInput}
              checked={profileForm.mayLeaveUnattended}
              onChange={(event) =>
                handlePickedUpChange(event.target.checked)
              }
            />
            <span>Child may leave unattended after class</span>
          </label>
        ) : (
          <span
            className={
              profileForm.mayLeaveUnattended
                ? styles.consentTrue
                : styles.consentFalse
            }
          >
            {profileForm.mayLeaveUnattended ? "\u2713" : "\u2717"}
          </span>
        )}
      </div>
      {saveError ? (
        <p className={styles.detailSaveError} role="alert">
          {saveError}
        </p>
      ) : null}
      {saveSuccess ? (
        <p className={styles.detailSaveSuccess} role="status">
          {saveSuccess}
        </p>
      ) : null}
      {isEditing ? (
        <div className={styles.detailActions}>
          <button
            type="button"
            className={`${styles.childActionButton} ${styles.saveButton}`}
            onClick={() => {
              void handleSave()
            }}
            disabled={isSaving}
          >
            {isSaving ? 'Saving...' : 'Save'}
          </button>
        </div>
      ) : null}
    </div>
  )

  const medicalPanel = (
    <div className={styles.childCard}>
      {isEditing ? (
        <div className={styles.medicalSections}>
          <div className={styles.medicalSection}>
            <p className={styles.sectionTitle}>Health</p>
            <div className={styles.medicalRows}>
              <div className={styles.medicalRow}>
                <span className={styles.medicalLabel}>Medical conditions</span>
                <textarea
                  rows={3}
                  className={styles.detailInput}
                  value={medicalForm.medicalConditions}
                  onChange={(event) =>
                    handleMedicalChange('medicalConditions', event.target.value)
                  }
                />
              </div>
              <div className={styles.medicalRow}>
                <span className={styles.medicalLabel}>Medications</span>
                <textarea
                  rows={3}
                  className={styles.detailInput}
                  value={medicalForm.medications}
                  onChange={(event) =>
                    handleMedicalChange('medications', event.target.value)
                  }
                />
              </div>
              <div className={styles.medicalRow}>
                <span className={styles.medicalLabel}>Disabilities</span>
                <textarea
                  rows={3}
                  className={styles.detailInput}
                  value={medicalForm.disabilities}
                  onChange={(event) =>
                    handleMedicalChange('disabilities', event.target.value)
                  }
                />
              </div>
              <div className={styles.medicalRow}>
                <span className={styles.medicalLabel}>Behavioural conditions</span>
                <textarea
                  rows={3}
                  className={styles.detailInput}
                  value={medicalForm.behaviouralConditions}
                  onChange={(event) =>
                    handleMedicalChange('behaviouralConditions', event.target.value)
                  }
                />
              </div>
              <div className={styles.medicalRow}>
                <span className={styles.medicalLabel}>Allergies</span>
                <textarea
                  rows={3}
                  className={styles.detailInput}
                  value={medicalForm.allergies}
                  onChange={(event) =>
                    handleMedicalChange('allergies', event.target.value)
                  }
                />
              </div>
              <div className={styles.medicalRow}>
                <span className={styles.medicalLabel}>Dietary needs</span>
                <textarea
                  rows={3}
                  className={styles.detailInput}
                  value={medicalForm.dietaryNeeds}
                  onChange={(event) =>
                    handleMedicalChange('dietaryNeeds', event.target.value)
                  }
                />
              </div>
            </div>
          </div>
          <div className={styles.medicalSection}>
            <p className={styles.sectionTitle}>Doctor / Surgery</p>
            <div className={styles.medicalRows}>
              <div className={styles.medicalRow}>
                <span className={styles.medicalLabel}>Doctor name</span>
                <input
                  type="text"
                  className={styles.detailInput}
                  value={medicalForm.doctorName}
                  onChange={(event) =>
                    handleMedicalChange('doctorName', event.target.value)
                  }
                />
              </div>
              <div className={styles.medicalRow}>
                <span className={styles.medicalLabel}>Surgery address</span>
                <textarea
                  rows={3}
                  className={styles.detailInput}
                  value={medicalForm.surgeryAddress}
                  onChange={(event) =>
                    handleMedicalChange('surgeryAddress', event.target.value)
                  }
                />
              </div>
              <div className={styles.medicalRow}>
                <span className={styles.medicalLabel}>Surgery telephone</span>
                <input
                  type="text"
                  className={styles.detailInput}
                  value={medicalForm.surgeryTelephone}
                  onChange={(event) =>
                    handleMedicalChange('surgeryTelephone', event.target.value)
                  }
                />
              </div>
            </div>
          </div>
        </div>
      ) : hasMedicalData ? (
        <div className={styles.medicalSections}>
          {healthRows.length > 0 && (
            <div className={styles.medicalSection}>
              <p className={styles.sectionTitle}>Health</p>
              <div className={styles.medicalRows}>
                {healthRows.map((row) => (
                  <div key={row.label} className={styles.medicalRow}>
                    <span className={styles.medicalLabel}>{row.label}</span>
                    <span className={styles.medicalValue}>{row.value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {doctorRows.length > 0 && (
            <div className={styles.medicalSection}>
              <p className={styles.sectionTitle}>Doctor / Surgery</p>
              <div className={styles.medicalRows}>
                {doctorRows.map((row) => (
                  <div key={row.label} className={styles.medicalRow}>
                    <span className={styles.medicalLabel}>{row.label}</span>
                    <span className={styles.medicalValue}>{row.value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <p className={styles.cardBody}>
          No medical information has been provided for this child.
        </p>
      )}
      {saveError ? (
        <p className={styles.detailSaveError} role="alert">
          {saveError}
        </p>
      ) : null}
      {saveSuccess ? (
        <p className={styles.detailSaveSuccess} role="status">
          {saveSuccess}
        </p>
      ) : null}
      {isEditing ? (
        <div className={styles.detailActions}>
          <button
            type="button"
            className={`${styles.childActionButton} ${styles.saveButton}`}
            onClick={() => {
              void handleSave()
            }}
            disabled={isSaving}
          >
            {isSaving ? 'Saving...' : 'Save'}
          </button>
        </div>
      ) : null}
    </div>
  )

  const completedBadgeCount = assignedBadges.filter((badge) => {
    const completedSkills = badge.skills.filter((skill) => skill.completedAt).length
    return (
      badge.isCompleted ||
      hasCompletedBadgeSkills(completedSkills, badge.skills.length)
    )
  }).length

  const badgesPanel = (
    <div className={styles.childCard}>
      <div className={styles.badgesHeader}>
        <h3 className={styles.cardTitle}>Badge progress</h3>
        <div className={styles.badgesSummary}>
          <span className={styles.badgesSummaryLine}>
            {assignedBadges.length} assigned
          </span>
          <span className={styles.badgesSummaryLine}>
            {completedBadgeCount} complete
          </span>
        </div>
      </div>

      <div className={styles.badgesList}>
        {assignedBadges.length === 0 ? (
          <p className={styles.cardBody}>
            No badges have been assigned to this child yet.
          </p>
        ) : assignedBadges.map((badge) => {
          const total = badge.skills.length
          const completed = badge.skills.filter((skill) => skill.completedAt).length
          const percent = total > 0 ? Math.round((completed / total) * 100) : 0
          const status =
            badge.isCompleted || hasCompletedBadgeSkills(completed, total)
              ? 'Complete'
              : completed === 0
                ? 'Not started'
                : 'In progress'
          const badgeCompleted = status === 'Complete'
          const badgeCompletedDate = formatBadgeDate(badge.completedAt)
          const isOpen = expandedBadgeId === badge.assignmentId

          return (
            <article key={badge.assignmentId} className={styles.badgesItem}>
              <button
                type="button"
                className={`${styles.badgesItemHeader} ${
                  badgeCompleted ? styles.badgesItemHeaderComplete : ''
                }`}
                onClick={() => setExpandedBadgeId((prev) => (prev === badge.assignmentId ? null : badge.assignmentId))}
                aria-expanded={isOpen}
                aria-controls={`badge-skills-${badge.assignmentId}`}
              >
                <div className={styles.badgesItemTitleRow}>
                  <span className={styles.badgesCode}>{categoryLabel(badge.category)}</span>
                  <h4 className={styles.badgesTitle}>{badge.name}</h4>
                  {badgeCompleted ? (
                    <span className={styles.badgesCompleteStar} aria-hidden="true">
                      ★
                    </span>
                  ) : null}
                  <ChevronDown size={19} className={`${styles.badgeExpandIcon} ${isOpen ? styles.badgeExpandIconOpen : ''}`} aria-hidden="true" />
                </div>
                <div className={styles.badgesStatusRow}>
                  <span className={styles.badgesStatus}>
                    {badgeCompleted && badgeCompletedDate ? `Completed ${badgeCompletedDate}` : status}
                  </span>
                </div>
                <div className={styles.badgesMetaRow}>
                  <span><strong>{completed}</strong> of {total} skills complete</span>
                </div>
                <div className={styles.badgesProgressTrack} role="progressbar" aria-label={`${badge.name} skills completed`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
                  <div
                    className={styles.badgesProgressFill}
                    style={{ width: `${percent}%` }}
                  />
                </div>
              </button>

              {isOpen ? (
                <ul className={styles.badgesSkillsList} id={`badge-skills-${badge.assignmentId}`}>
                  {badge.skills.map((skill) => {
                    const done = Boolean(skill.completedAt)
                    const completedDate = formatBadgeDate(skill.completedAt)
                    return (
                      <li
                        key={skill.id}
                        className={`${styles.badgesSkillRow} ${done ? styles.badgesSkillDone : ''}`}
                      >
                        <span className={styles.badgeSkillIcon} aria-hidden="true">{done ? <CheckCircle2 size={19} /> : <Circle size={19} />}</span>
                        <span className={styles.badgesSkillText}>{skill.name}{skill.description && <span className={styles.badgeSkillDescription}>{skill.description}</span>}</span>
                        <span className={styles.badgesSkillState}>
                          <span className={styles.badgeSkillStatus}>{done ? 'Complete' : 'Pending'}</span>
                          {done && completedDate && <time className={styles.badgeSkillDate} dateTime={skill.completedAt ?? undefined}>{completedDate}</time>}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              ) : null}
            </article>
          )
        })}
      </div>
    </div>
  )

  return (
    <div className={styles.childDetail}>
      <div className={styles.childIdentity}>
        <div className={styles.childIdentityRow}>
          <span className={styles.childProfileAvatar} aria-hidden="true">{`${selectedChild.firstName?.trim().charAt(0) ?? ''}${selectedChild.lastName?.trim().charAt(0) ?? ''}`.toUpperCase()}</span>
          <div className={styles.childIdentityBlock}>
            <div className={styles.childNameLarge}>
              {(selectedChild.firstName ?? '').trim() || '-'}{' '}
              {(selectedChild.lastName ?? '').trim()}
            </div>
            <div className={styles.childIdentityMeta}>
              <span>{formatDob(selectedChild.dateOfBirth)}</span>
              <span className={styles.childIdentityDot} aria-hidden="true">
                •
              </span>
              <span>{age === null ? '-' : `${age} years old`}</span>
            </div>
          </div>
          {showEditButton ? (
            <div className={styles.desktopBookButton}>
              <button
                type="button"
                className={`${styles.editButton} ${styles.childHeaderEditButton}`}
                onClick={handleToggleEdit}
              >
                <Pencil size={15} aria-hidden="true" />
                {isEditing ? 'Cancel editing' : activeTab === 'medical' ? 'Edit medical details' : 'Edit profile'}
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <AccountDialog destructive busy={isRemoving} open={removeDialogOpen} onOpenChange={(open) => { if (!isRemoving) setRemoveDialogOpen(open) }} title="Remove this child from your account?" description="This child will be removed from your account. You cannot undo this action.">
        <p className={dialogStyles.notice}>A child with active or future class bookings cannot be removed. Please contact the club if you need help ending their bookings.</p>
        {removeError ? <p role="alert" className={styles.detailSaveError}>{removeError}</p> : null}
        <div className={dialogStyles.dialogActions}>
          <button type="button" className={dialogStyles.button} disabled={isRemoving} onClick={() => setRemoveDialogOpen(false)}>Keep child</button>
          <button type="button" className={`${dialogStyles.button} ${dialogStyles.destructive}`} disabled={isRemoving} onClick={() => void handleRemoveChild()}>{isRemoving ? 'Removing...' : 'Remove child'}</button>
        </div>
      </AccountDialog>

      <div className={styles.desktopChildView}>
        <div className={styles.childTabsRow}>
          <div className={styles.childTabs}>
            {(['profile', 'medical', 'badges'] as DetailTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                className={`${styles.childTab} ${
                  activeTab === tab ? styles.childTabActive : ''
                }`}
                onClick={() => handleTabChange(tab)}
                aria-pressed={activeTab === tab}
              >
                {tab === 'profile' ? <UserRound size={19} aria-hidden="true" /> : tab === 'medical' ? <HeartPulse size={19} aria-hidden="true" /> : <Award size={19} aria-hidden="true" />}
                {tab === 'profile'
                  ? 'Profile'
                  : tab === 'medical'
                  ? 'Medical'
                  : 'Badges'}
              </button>
            ))}
          </div>
        </div>

        {activeTab === 'profile' ? profilePanel : null}
        {activeTab === 'medical' ? medicalPanel : null}
        {activeTab === 'badges' ? badgesPanel : null}
      </div>

      <div className={styles.mobileChildView}>
        <div className={styles.mobileSections}>
          {([
            { key: 'profile', label: 'Profile', content: profilePanel, editable: true },
            { key: 'medical', label: 'Medical', content: medicalPanel, editable: true },
            { key: 'badges', label: 'Badges', content: badgesPanel, editable: false },
          ] as const).map((section) => {
            const open = activeMobileSection === section.key
            const canEdit = section.editable
            return (
              <section key={section.key} className={styles.mobileSectionCard} data-open={open}>
                <div
                  className={`${styles.mobileSectionHeader} ${
                    open ? styles.mobileSectionHeaderActive : ''
                  }`}
                >
                  <button
                    type="button"
                    className={styles.mobileSectionToggle}
                    onClick={() => handleMobileSectionChange(section.key)}
                    aria-expanded={open}
                    aria-controls={`${mobileSectionId}-${section.key}`}
                  >
                    <span className={styles.mobileSectionIcon} aria-hidden="true">{section.key === 'profile' ? <UserRound size={19} /> : section.key === 'medical' ? <HeartPulse size={19} /> : <Award size={19} />}</span>
                    <span className={styles.mobileSectionLabel}><strong>{section.label}</strong><span>{section.key === 'profile' ? 'Personal details and permissions' : section.key === 'medical' ? 'Health and care information' : 'Skills, awards and progress'}</span></span>
                    <span
                      className={`${styles.mobileSectionChevron} ${
                        open ? styles.mobileSectionChevronOpen : ''
                      }`}
                      aria-hidden="true"
                    >
                      <ChevronDown size={18} />
                    </span>
                  </button>
                </div>
                <div
                  className={`${styles.mobileSectionContent} ${
                    open ? styles.mobileSectionContentOpen : ''
                  }`}
                  id={`${mobileSectionId}-${section.key}`}
                  hidden={!open}
                >
                  {open && canEdit && <div className={styles.mobileSectionToolbar}><button type="button" className={styles.editButton} onClick={handleToggleEdit}><Pencil size={15} aria-hidden="true" />{isEditing ? 'Cancel editing' : section.key === 'medical' ? 'Edit medical details' : 'Edit profile'}</button></div>}
                  {section.content}
                </div>
              </section>
            )
          })}
        </div>
      </div>

      <section className={styles.childAccountActions} aria-label="Child account settings">
        <div><h3>Remove from account</h3></div>
        <button type="button" className={styles.removeChildButton} onClick={() => { setRemoveError(null); setRemoveDialogOpen(true) }}><Trash2 size={16} aria-hidden="true" />Remove child</button>
      </section>
    </div>
  )
}
