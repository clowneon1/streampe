# StreamPe 2.5 release notes (draft)

## New design

- Every screen has a new, calmer look with one accent colour: the dashboard, the StreamPe window, the sign-in page, the voice studio and the website.
- The StreamPe window is split into Home and Settings.
- Your own alert styles and templates are kept.

## Phones and the password

- The password now covers phones as well as the dashboard. Set it in the StreamPe window under Settings.
- With no password, any phone on your network can connect, as before.
- With a password, a phone asks for it once and then stays signed in. Changing the password signs out every phone.
- A browser on another device can now sign out from the bottom of the dashboard sidebar.
- The new Phones tab in the control panel lists connected phones and lets you remove one. A removed phone must enter the password again.
- If you set a password, update the phone app too. The phone app from StreamPe 2.4.1 or earlier cannot ask for one and will not connect.
- The phone app now reconnects by itself after it is restarted.
- Google Pay is switched off in the phone app for now, because its payments were not detected reliably. Support is coming soon. PhonePe and Amazon Pay work as before.

## Voices

- Spoken alerts work again. The online voices stopped working, so StreamPe now has its own voices that run on your PC, free and without internet.
- Open the voice studio and choose Download voice engine once (133 MB). You can remove it there too. Until then your computer's own voice reads the alerts.
- There are ten voices, for Hindi and English. The pitch setting and the other languages are gone.
- Hindi sounds natural even when names and messages are typed in English letters. The text on screen stays as typed.
- If a name is said wrong, correct it in the voice studio. It applies to every alert.
- Your templates move to the new voices by themselves. Check the voice and language you want in the voice studio.

## Security and reliability

- Websites you visit can no longer send commands to StreamPe in the background.
- Other devices on your network can no longer stop or restart StreamPe.
- Text in a payment, such as a sender name, can no longer run code in the overlays.
- Custom JavaScript in templates is removed. Custom HTML and CSS still work.
- Fonts and scripts ship with the app instead of loading from other websites.
- Earnings are better protected against lost or damaged files and bad imports.
- The phone app sends only payment notifications, and no longer counts some payments twice.
- Notifications that are not payments are no longer written to the logs in full.
- Very large images and sounds no longer stop the dashboard from keeping a backup of your settings in the browser.
