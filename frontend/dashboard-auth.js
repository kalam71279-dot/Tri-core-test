(() => {
  const client = window.TRI_CORE_SUPABASE_CLIENT;

  const byId = (id) => document.getElementById(id);
  const avatarButton = byId("profile-button");
  const profileMenu = byId("profile-menu");
  const dialog = byId("profile-dialog");
  const authSection = byId("auth-section");
  const signedInSection = byId("signed-in-section");
  const message = byId("profile-message");
  const authForm = byId("auth-form");
  const profileForm = byId("profile-form");
  const photoInput = byId("profile-photo");
  let currentUser = null;
  let isSignUp = false;
  document.body.classList.add("auth-pending");

  function showMessage(text, kind = "") {
    message.textContent = text;
    message.dataset.kind = kind;
  }

  function initials(user) {
    if (!user) return "TC";
    const name = user?.user_metadata?.display_name || user?.user_metadata?.full_name || user?.email || "TC";
    return name.trim().split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "TC";
  }

  function setAvatar(element, user) {
    element.replaceChildren();
    const photoUrl = user?.user_metadata?.avatar_url || user?.user_metadata?.picture;
    if (photoUrl) {
      try {
        const parsed = new URL(photoUrl);
        if (parsed.protocol === "https:") {
          const image = document.createElement("img");
          image.src = parsed.href;
          image.alt = "";
          image.referrerPolicy = "no-referrer";
          element.append(image);
          return;
        }
      } catch (error) {
        // Fall back to initials if a profile photo URL is invalid.
      }
    }
    element.textContent = initials(user);
  }

  function renderUser(user) {
    currentUser = user;
    window.TRI_CORE_AUTH_USER = user;
    document.body.classList.toggle("auth-required", !user);
    document.body.classList.remove("auth-pending");
    byId("account-save-hint").textContent = user
      ? "Your notebooks sync to your account"
      : "Sign in to create and sync notebooks";
    setAvatar(avatarButton, user);
    setAvatar(byId("profile-preview"), user);
    byId("profile-menu-label").textContent = user?.email || "Not signed in";
    byId("profile-open").textContent = user ? "Edit profile" : "Sign in / Create account";
    byId("profile-signout").hidden = !user;
    authSection.hidden = Boolean(user);
    signedInSection.hidden = !user;
    if (user) {
      if (dialog.open) dialog.close();
      byId("profile-name").value = user.user_metadata?.display_name || user.user_metadata?.full_name || "";
      byId("profile-email").value = user.email || "";
    }
    document.dispatchEvent(new CustomEvent("tri-core-auth-state", { detail: { user, client } }));
  }

  function openDialog() {
    profileMenu.hidden = true;
    avatarButton.setAttribute("aria-expanded", "false");
    showMessage(client ? "" : "আগে supabase-config.js-এ Supabase project URL ও public key বসান।", client ? "" : "error");
    if (!dialog.open) dialog.showModal();
  }

  window.TRI_CORE_REQUIRE_AUTH = (prompt = "Sign in to create and save notebooks.") => {
    openDialog();
    if (!currentUser) showMessage(prompt);
  };

  function setBusy(button, busy, busyText = "Please wait…") {
    if (busy) {
      button.dataset.label = button.textContent;
      button.textContent = busyText;
      button.disabled = true;
    } else {
      button.textContent = button.dataset.label || button.textContent;
      button.disabled = false;
    }
  }

  avatarButton.addEventListener("click", () => {
    profileMenu.hidden = !profileMenu.hidden;
    avatarButton.setAttribute("aria-expanded", String(!profileMenu.hidden));
  });
  byId("profile-open").addEventListener("click", openDialog);
  byId("profile-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".profile-area") && !profileMenu.hidden) {
      profileMenu.hidden = true;
      avatarButton.setAttribute("aria-expanded", "false");
    }
  });

  byId("auth-mode-toggle").addEventListener("click", () => {
    isSignUp = !isSignUp;
    byId("signup-name-field").hidden = !isSignUp;
    byId("auth-password").autocomplete = isSignUp ? "new-password" : "current-password";
    byId("auth-submit").textContent = isSignUp ? "Create account" : "Sign in";
    byId("auth-mode-toggle").textContent = isSignUp ? "Already have an account? Sign in" : "New here? Create an account";
    showMessage("");
  });

  byId("google-signin").addEventListener("click", async (event) => {
    if (!client) return openDialog();
    const button = event.currentTarget;
    setBusy(button, true, "Opening Google…");
    const { error } = await client.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}${window.location.pathname}` },
    });
    if (error) {
      setBusy(button, false);
      showMessage(error.message, "error");
    }
  });

  authForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!client) return showMessage("আগে supabase-config.js-এ Supabase project URL ও public key বসান।", "error");
    const button = byId("auth-submit");
    setBusy(button, true);
    const email = byId("auth-email").value.trim();
    const password = byId("auth-password").value;
    let result;
    if (isSignUp) {
      result = await client.auth.signUp({
        email,
        password,
        options: {
          data: { display_name: byId("signup-name").value.trim() },
          emailRedirectTo: `${window.location.origin}${window.location.pathname}`,
        },
      });
    } else {
      result = await client.auth.signInWithPassword({ email, password });
    }
    setBusy(button, false);
    if (result.error) return showMessage(result.error.message, "error");
    if (isSignUp && !result.data.session) {
      showMessage("অ্যাকাউন্ট তৈরি হয়েছে। Email inbox থেকে verification link খুলুন।", "success");
      return;
    }
    renderUser(result.data.user);
    showMessage(isSignUp ? "অ্যাকাউন্ট তৈরি হয়েছে।" : "Sign in সফল হয়েছে।", "success");
  });

  profileForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!client || !currentUser) return;
    const button = profileForm.querySelector("button[type='submit']");
    setBusy(button, true, "Saving…");
    const { data, error } = await client.auth.updateUser({
      data: { display_name: byId("profile-name").value.trim() },
    });
    setBusy(button, false);
    if (error) return showMessage(error.message, "error");
    renderUser(data.user);
    showMessage("Profile সংরক্ষণ হয়েছে।", "success");
  });

  photoInput.addEventListener("change", async () => {
    const file = photoInput.files?.[0];
    photoInput.value = "";
    if (!file || !client || !currentUser) return;
    const allowedTypes = ["image/png", "image/jpeg", "image/webp"];
    if (!allowedTypes.includes(file.type)) return showMessage("PNG, JPG বা WebP ছবি বেছে নিন।", "error");
    if (file.size > 2 * 1024 * 1024) return showMessage("ছবিটি 2 MB-এর চেয়ে ছোট হতে হবে।", "error");

    showMessage("ছবি upload হচ্ছে…");
    const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `${currentUser.id}/avatar.${extension}`;
    const { error: uploadError } = await client.storage.from("avatars").upload(path, file, {
      contentType: file.type,
      cacheControl: "3600",
      upsert: true,
    });
    if (uploadError) return showMessage(`ছবি upload হয়নি: ${uploadError.message}`, "error");
    const { data: publicUrl } = client.storage.from("avatars").getPublicUrl(path);
    const { data, error } = await client.auth.updateUser({ data: { avatar_url: publicUrl.publicUrl } });
    if (error) return showMessage(`ছবি রাখা হয়েছে, profile update হয়নি: ${error.message}`, "error");
    renderUser(data.user);
    showMessage("Profile photo সংরক্ষণ হয়েছে।", "success");
  });

  byId("profile-signout").addEventListener("click", async () => {
    if (!client) return;
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) showMessage(error.message, "error");
    else {
      renderUser(null);
      showMessage("আপনি sign out করেছেন।", "success");
    }
  });

  if (!client) {
    renderUser(null);
    return;
  }
  client.auth.onAuthStateChange((_event, session) => renderUser(session?.user || null));
})();
