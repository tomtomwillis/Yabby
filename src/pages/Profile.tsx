import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { getAuth } from 'firebase/auth';
import { ApiError } from '../api/client';
import { ProfileSaveError, saveProfile } from '../api/areas/profiles';
import { clearUserCache, loadUserProfile } from '../utils/userCache';
import { sanitizeHtml, sanitizeText } from '../utils/sanitise';
import Header from '../components/basic/Header';
import { useAdmin } from '../utils/useAdmin';
import ProfileView from '../components/profile/ProfileView';
import ProfileEditForm from '../components/profile/ProfileEditForm';
import AccountSettings from '../components/profile/AccountSettings';
import {
  EMPTY_PROFILE,
  PRONOUNS_MAX,
  draftFrom,
  validateProfileDraft,
  type ProfileDraft,
  type SavedProfile,
} from '../components/profile/profileDraft';
import './Profile.css';

const Profile: React.FC = () => {
  const auth = getAuth();
  const user = auth.currentUser;
  const [profile, setProfile] = useState<SavedProfile>(EMPTY_PROFILE);
  /** The edit form's copy while editing; null when not. */
  const [draft, setDraft] = useState<ProfileDraft | null>(null);
  const nextSocialId = useRef(0);
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [limitError, setLimitError] = useState('');
  const [nekoEnabled, setNekoEnabled] = useState(false);
  const [designToolEnabled, setDesignToolEnabled] = useState(false);
  const { isAdmin } = useAdmin();

  useEffect(() => {
    const fetchProfile = async () => {
      const currentUser = auth.currentUser;
      if (currentUser) {
        try {
          // Fresh, not the cached copy: this is the page that edits it.
          clearUserCache(currentUser.uid);
          const data = await loadUserProfile(currentUser.uid);
          const color = data.color || 'blue';
          const shape = data.shape || 'star';

          setProfile({
            username: data.hasUsername ? data.username : '',
            color,
            shape,
            avatar: data.avatar || `/Stickers/avatar_${shape}_${color}.webp`,
            bio: data.bio,
            pronouns: data.pronouns,
            siteUrl: data.siteUrl,
            locationFlag: data.locationFlag,
            locationText: data.locationText,
            socials: data.socials,
          });
          setAvatarBroken(false);
          setNekoEnabled(data.nekoEnabled);
          setDesignToolEnabled(data.designToolEnabled);
        } catch (error) {
          console.error('Error fetching profile:', error);
        }
      }
      setLoading(false);
    };

    const unsubscribe = auth.onAuthStateChanged((user) => {
      if (user) {
        fetchProfile();
      } else {
        setLoading(false);
      }
    });

    fetchProfile();
    return () => unsubscribe();
  }, []);

  const handleStartEditing = () => {
    setDraft(draftFrom(profile, () => nextSocialId.current++));
    setSaveMessage('');
    setLimitError('');
  };

  const handleCancel = () => {
    setDraft(null);
    setSaveMessage('');
    setLimitError('');
  };

  // Stable, because AvatarPreview's effects depend on the callbacks built on it.
  const updateDraft = useCallback((patch: Partial<ProfileDraft>) => {
    setDraft((current) => (current ? { ...current, ...patch } : current));
  }, []);

  const handleSave = async () => {
    if (!user || !draft) return;

    const checked = validateProfileDraft(draft);
    if ('error' in checked) {
      setSaveMessage(checked.error);
      setSaveSuccess(false);
      return;
    }
    const { username: newUsername, socials: newSocials } = checked;

    setSaving(true);
    setSaveMessage('');
    setSaveSuccess(false);

    try {
      const sanitizedBio = sanitizeHtml(draft.bio.trim());
      const sanitizedPronouns = sanitizeText(draft.pronouns.trim()).slice(0, PRONOUNS_MAX);
      // A web address never carries markup, so strip tags outright.
      const sanitizedSiteUrl = sanitizeText(draft.siteUrl.trim());
      const sanitizedLocationText = sanitizeHtml(draft.locationText.trim());

      await saveProfile(
        user.uid,
        {
          username: newUsername,
          color: draft.color,
          shape: draft.shape,
          avatar: draft.avatar,
          bio: sanitizedBio,
          pronouns: sanitizedPronouns,
          siteUrl: sanitizedSiteUrl,
          locationFlag: draft.locationFlag,
          locationText: sanitizedLocationText,
          socials: newSocials,
        },
        { username: profile.username, socials: profile.socials },
      );

      setProfile({
        username: newUsername,
        color: draft.color,
        shape: draft.shape,
        avatar: draft.avatar,
        bio: sanitizedBio,
        pronouns: sanitizedPronouns,
        siteUrl: sanitizedSiteUrl,
        locationFlag: draft.locationFlag,
        locationText: sanitizedLocationText,
        socials: newSocials,
      });
      setAvatarBroken(false);
      setDraft(null);
      clearUserCache(user.uid);
      setSaveMessage('Profile updated!');
      setSaveSuccess(true);

      setTimeout(() => {
        setSaveMessage('');
        setSaveSuccess(false);
      }, 3000);
    } catch (error) {
      console.error('Error saving profile:', error);
      // On Firestore, a rename that loses the race for a name lands here, since
      // the reservation create is what the rules refuse.
      setSaveMessage(
        error instanceof ProfileSaveError || (error instanceof ApiError && error.status > 0 && error.status < 500)
          ? error.message
          : newUsername.toLowerCase() !== profile.username.toLowerCase()
            ? 'Could not save — that username may have just been taken.'
            : 'Failed to save. Please try again.'
      );
      setSaveSuccess(false);

      setTimeout(() => {
        setSaveMessage('');
      }, 5000);
    } finally {
      setSaving(false);
    }
  };

  const handleLimitExceeded = (type: 'words' | 'chars', field: string) => {
    const errorMsg = type === 'words'
      ? `${field} word limit exceeded`
      : `${field} character limit exceeded`;
    setLimitError(errorMsg);

    setTimeout(() => {
      setLimitError('');
    }, 3000);
  };

  if (loading) {
    return (
      <div className="me-page">
        <p className="me-status">loading…</p>
      </div>
    );
  }

  const isEditing = draft !== null;

  return (
    <div className="me-page">
      <Header title="Profile" subtitle="Your Corner of the Village" />

      <div className="me-bar">
        <span className="me-bar-label">{isEditing ? 'editing' : 'you'}</span>
        <span className="me-bar-rule" aria-hidden="true"></span>
        {!isEditing && (
          <>
            <button type="button" className="me-act" onClick={handleStartEditing}>edit</button>
            <span className="me-sep" aria-hidden="true">·</span>
          </>
        )}
        {user && (
          <Link to={`/user/${user.uid}`} className="me-act">public page</Link>
        )}
      </div>

      {draft ? (
        <ProfileEditForm
          draft={draft}
          onChange={updateDraft}
          nextSocialId={() => nextSocialId.current++}
          onLimitExceeded={handleLimitExceeded}
          limitError={limitError}
          saveMessage={saveMessage}
          saveSuccess={saveSuccess}
          saving={saving}
          onSave={handleSave}
          onCancel={handleCancel}
        />
      ) : (
        <ProfileView
          profile={profile}
          avatarBroken={avatarBroken}
          onAvatarError={() => setAvatarBroken(true)}
          saveMessage={saveMessage}
          saveSuccess={saveSuccess}
        />
      )}

      <AccountSettings
        user={user}
        isAdmin={isAdmin}
        nekoEnabled={nekoEnabled}
        setNekoEnabled={setNekoEnabled}
        designToolEnabled={designToolEnabled}
        setDesignToolEnabled={setDesignToolEnabled}
      />
    </div>
  );
};

export default Profile;
