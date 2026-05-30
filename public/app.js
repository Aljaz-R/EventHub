import {createApp} from "https://unpkg.com/vue@3.5.35/dist/vue.esm-browser.prod.js";
import {initializeApp} from "https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js";
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js";

const config = window.EVENTHUB_CONFIG;
const firebaseApp = initializeApp(config.firebase);
const auth = getAuth(firebaseApp);

if (config.useAuthEmulator) {
  connectAuthEmulator(auth, config.authEmulatorUrl, {disableWarnings: true});
}

function localDateTime(hoursFromNow = 24) {
  const date = new Date(Date.now() + hoursFromNow * 60 * 60 * 1000);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

function fileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Datoteke ni bilo mogoče prebrati."));
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.readAsDataURL(file);
  });
}

createApp({
  data() {
    return {
      activeTab: "events",
      authReady: false,
      backendOnline: false,
      user: null,
      events: [],
      bookings: [],
      notifications: [],
      profile: {},
      authMode: "login",
      authForm: {
        email: "demo.eventhub@example.com",
        password: "Demo123!",
      },
      profileForm: {
        displayName: "",
      },
      eventForm: {
        title: "",
        description: "",
        location: "Maribor",
        startsAt: localDateTime(),
        capacity: 30,
      },
      attachmentForm: {
        eventId: "",
        file: null,
      },
      notice: {
        text: "",
        type: "success",
      },
      busy: {},
    };
  },

  computed: {
    activeBookings() {
      return this.bookings.filter((booking) => booking.status === "confirmed");
    },

    myEvents() {
      if (!this.user) return [];
      return this.events.filter((event) => event.organizerId === this.user.uid);
    },
  },

  methods: {
    showNotice(text, type = "success") {
      this.notice = {text, type};
      window.scrollTo({top: 0, behavior: "smooth"});
    },

    errorMessage(error) {
      const authMessages = {
        "auth/email-already-in-use": "Ta e-poštni naslov je že registriran.",
        "auth/invalid-credential": "E-pošta ali geslo ni pravilno.",
        "auth/weak-password": "Geslo mora vsebovati najmanj 6 znakov.",
      };
      return authMessages[error.code] || error.message || "Prišlo je do napake.";
    },

    async run(key, action) {
      this.busy[key] = true;
      try {
        return await action();
      } catch (error) {
        this.showNotice(this.errorMessage(error), "error");
        throw error;
      } finally {
        this.busy[key] = false;
      }
    },

    async api(path, {method = "GET", body} = {}) {
      if (!this.user) throw new Error("Za nadaljevanje se prijavi.");
      const token = await this.user.getIdToken();
      const response = await fetch(`${config.functionsBase}/${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? {"Content-Type": "application/json"} : {}),
        },
        ...(body ? {body: JSON.stringify(body)} : {}),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "API zahteva ni uspela.");
      return payload;
    },

    async checkHealth() {
      try {
        const response = await fetch(`${config.functionsBase}/health`);
        this.backendOnline = response.ok;
      } catch {
        this.backendOnline = false;
      }
    },

    toggleAuthMode() {
      this.authMode = this.authMode === "login" ? "register" : "login";
      this.notice.text = "";
    },

    async submitAuth() {
      try {
        await this.run("auth", async () => {
          if (this.authMode === "register") {
            await createUserWithEmailAndPassword(auth, this.authForm.email, this.authForm.password);
            this.showNotice("Račun je ustvarjen. Dobrodošel/a v EventHubu.");
          } else {
            await signInWithEmailAndPassword(auth, this.authForm.email, this.authForm.password);
            this.showNotice("Prijava je uspela.");
          }
        });
      } catch {
        // The notice is already shown by run().
      }
    },

    async logout() {
      await signOut(auth);
      this.showNotice("Odjava je uspela.");
    },

    async refreshAll() {
      await Promise.all([
        this.loadEvents(),
        this.loadBookings(),
        this.loadNotifications(),
        this.loadProfile(),
      ]);
    },

    async loadEvents() {
      try {
        const result = await this.api("listEvents");
        this.events = result.items;
      } catch (error) {
        this.showNotice(this.errorMessage(error), "error");
      }
    },

    async loadBookings() {
      try {
        const result = await this.api("listMyBookings");
        this.bookings = result.items;
      } catch (error) {
        this.showNotice(this.errorMessage(error), "error");
      }
    },

    async loadNotifications() {
      try {
        const result = await this.api("listMyNotifications");
        this.notifications = result.items;
      } catch (error) {
        this.showNotice(this.errorMessage(error), "error");
      }
    },

    async loadProfile() {
      try {
        this.profile = await this.api("getMyProfile");
        this.profileForm.displayName = this.profile.displayName || "";
      } catch (error) {
        this.showNotice(this.errorMessage(error), "error");
      }
    },

    async openNotifications() {
      this.activeTab = "notifications";
      await this.loadNotifications();
    },

    async saveProfile() {
      try {
        await this.run("profile", async () => {
          this.profile = await this.api("updateMyProfile", {
            method: "POST",
            body: {displayName: this.profileForm.displayName},
          });
          this.showNotice("Profil je shranjen.");
        });
      } catch {
        // The notice is already shown by run().
      }
    },

    async createEvent() {
      try {
        await this.run("createEvent", async () => {
          const event = await this.api("createEvent", {
            method: "POST",
            body: {
              ...this.eventForm,
              startsAt: new Date(this.eventForm.startsAt).toISOString(),
            },
          });
          this.events.push(event);
          this.events.sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt)));
          this.eventForm = {
            title: "",
            description: "",
            location: "Maribor",
            startsAt: localDateTime(),
            capacity: 30,
          };
          this.attachmentForm.eventId = event.id;
          this.activeTab = "events";
          this.showNotice("Dogodek je ustvarjen. Firestore sprožilec bo pripravil obvestilo.");
        });
      } catch {
        // The notice is already shown by run().
      }
    },

    async createBooking(event) {
      try {
        await this.run(`booking-${event.id}`, async () => {
          const booking = await this.api("createBooking", {
            method: "POST",
            body: {eventId: event.id},
          });
          this.bookings.push(booking);
          event.bookedSeats = (event.bookedSeats || 0) + 1;
          this.showNotice(`Prijava na dogodek '${event.title}' je potrjena.`);
        });
      } catch {
        // The notice is already shown by run().
      }
    },

    async cancelBooking(booking) {
      try {
        await this.run(`cancel-${booking.id}`, async () => {
          const updated = await this.api("cancelBooking", {
            method: "POST",
            body: {bookingId: booking.id},
          });
          Object.assign(booking, updated);
          const event = this.events.find((item) => item.id === booking.eventId);
          if (event) event.bookedSeats = Math.max(0, (event.bookedSeats || 0) - 1);
          this.showNotice("Prijava je preklicana.");
        });
      } catch {
        // The notice is already shown by run().
      }
    },

    selectAttachment(event) {
      this.attachmentForm.file = event.target.files[0] || null;
    },

    async uploadAttachment() {
      try {
        await this.run("attachment", async () => {
          const file = this.attachmentForm.file;
          if (!file) throw new Error("Izberi datoteko.");
          await this.api("uploadAttachment", {
            method: "POST",
            body: {
              eventId: this.attachmentForm.eventId,
              filename: file.name,
              contentType: file.type,
              contentBase64: await fileAsBase64(file),
            },
          });
          this.attachmentForm.file = null;
          this.showNotice("Priponka je naložena. Storage sprožilec jo bo evidentiral.");
        });
      } catch {
        // The notice is already shown by run().
      }
    },

    isBooked(eventId) {
      return this.activeBookings.some((booking) => booking.eventId === eventId);
    },

    isFull(event) {
      return (event.bookedSeats || 0) >= event.capacity;
    },

    formatDate(value) {
      if (!value) return "Datum ni na voljo";
      return new Intl.DateTimeFormat("sl-SI", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value));
    },

    day(value) {
      return new Intl.DateTimeFormat("sl-SI", {day: "2-digit"}).format(new Date(value));
    },

    month(value) {
      return new Intl.DateTimeFormat("sl-SI", {month: "short"}).format(new Date(value));
    },
  },

  mounted() {
    this.checkHealth();
    onAuthStateChanged(auth, async (user) => {
      this.user = user;
      this.authReady = true;
      if (user) {
        await this.refreshAll();
      } else {
        this.events = [];
        this.bookings = [];
        this.notifications = [];
        this.profile = {};
      }
    });
  },
}).mount("#app");
