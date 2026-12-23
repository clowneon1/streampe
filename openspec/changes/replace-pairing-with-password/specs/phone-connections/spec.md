# Spec Delta

## Purpose

Defines which phones may connect to StreamPe and send payments, how a phone signs in when a password is set, and how the streamer sees and removes connected phones.

## ADDED Requirements

### Requirement: Open connection without a password
When no password is set, the PC SHALL accept any phone app on the local network without approval or a prompt.

#### Scenario: New phone, no password
- **WHEN** no password is set and a phone that has never connected before connects
- **THEN** it is connected without any prompt on the phone or the PC, and its payments appear as alerts

#### Scenario: Second phone, no password
- **WHEN** one phone is connected and a different phone connects
- **THEN** both are connected and both can send payments

#### Scenario: Released phone app, no password
- **WHEN** no password is set and a phone app of version 2.4.1 or earlier sends a payment
- **THEN** the payment is accepted, including when it is the first message sent

### Requirement: Password on first connection
When a password is set, the PC SHALL accept payments from a phone only after that phone has signed in, and the phone app SHALL ask the user for the password.

#### Scenario: Correct password
- **WHEN** a password is set and the user of a new phone enters it correctly
- **THEN** the phone is connected and payments waiting on the phone are delivered

#### Scenario: Wrong password
- **WHEN** the user enters a wrong password
- **THEN** the phone says the password is incorrect and lets the user try again

#### Scenario: Payment before sign-in
- **WHEN** a password is set and a device sends a payment before signing in
- **THEN** no alert is shown and nothing is written to the donation records

#### Scenario: User cancels the prompt
- **WHEN** the user cancels the password prompt
- **THEN** the phone stays disconnected and does not ask again until the user taps Connect

#### Scenario: Phone app cannot ask for a password
- **WHEN** a password is set and a phone app of version 2.4.1 or earlier connects
- **THEN** its payments are ignored and the Phones tab says the phone app needs an update

### Requirement: Phone stays signed in
A phone that signed in with the password SHALL reconnect to the same PC without asking again until it is removed or the password is set, changed or turned off.

#### Scenario: Reconnect after a restart
- **WHEN** a signed-in phone reconnects after the phone app, the PC app or the network restarted
- **THEN** it is connected without a prompt

#### Scenario: Password changed
- **WHEN** the password is changed while phones are connected
- **THEN** those phones stop being accepted at once and each asks for the new password

#### Scenario: Password set for the first time
- **WHEN** phones are connected without a password and a password is then set
- **THEN** those phones stop being accepted at once and each asks for the password

#### Scenario: Password turned off
- **WHEN** a phone is waiting for a password and the password is turned off
- **THEN** the phone is connected without entering one

### Requirement: Password guessing is limited
The PC SHALL refuse further sign-in attempts from a device for one minute after five wrong passwords, counting phone and dashboard attempts together.

#### Scenario: Too many attempts
- **WHEN** a device has entered five wrong passwords in a row
- **THEN** the next attempt is refused even with the correct password, and the phone says to wait a minute

### Requirement: Connected phones are listed
The dashboard SHALL have a Phones tab that lists the phones connected now, and SHALL NOT show approval requests.

#### Scenario: Phone connects and disconnects
- **WHEN** a phone connects and later disconnects
- **THEN** it appears in the list with its name and address, and leaves the list after it disconnects, without reloading the page

#### Scenario: No phones
- **WHEN** no phone is connected
- **THEN** the tab says so and explains how to connect one

#### Scenario: Secrets stay private
- **WHEN** the list of phones is requested
- **THEN** the response contains no password, sign-in token or token hash

#### Scenario: Untrusted phone name
- **WHEN** a phone reports a name containing HTML
- **THEN** the dashboard shows plain text and runs nothing

### Requirement: Phones can be removed
Anyone allowed to use the dashboard SHALL be able to remove a connected phone from any device, which disconnects the phone and ends its sign-in.

#### Scenario: Remove with a password set
- **WHEN** a phone is removed while a password is set and the user taps Connect on that phone
- **THEN** the phone asks for the password again

#### Scenario: Remove with no password
- **WHEN** a phone is removed while no password is set
- **THEN** it stays disconnected until its user taps Connect, after which it connects without a prompt

#### Scenario: The confirmation is honest
- **WHEN** the user chooses Remove while no password is set
- **THEN** the confirmation says the phone can connect again and that setting a password prevents this

#### Scenario: Dashboard opened on the LAN address
- **WHEN** the dashboard is open on the PC's LAN address, or on another signed-in device, and the user removes a phone
- **THEN** the phone is removed

#### Scenario: Not signed in to the dashboard
- **WHEN** a password is set and a device that has not signed in asks to list or remove phones
- **THEN** the request is refused

### Requirement: Web pages cannot act as phones
The PC SHALL refuse phone connections opened by a web page from another site, whether or not a password is set.

#### Scenario: Cross-site page
- **WHEN** a page from another site opens the phone connection
- **THEN** the connection is refused

### Requirement: The phone moves to another PC only when asked
The phone app SHALL send payments only to the PC its user last connected to. An automatic reconnect or an address change SHALL NOT switch it to a different PC.

#### Scenario: Another PC answers
- **WHEN** the phone reconnects automatically and a different StreamPe PC answers at that address
- **THEN** the phone sends it nothing and asks the user to connect again

#### Scenario: The PC changes address
- **WHEN** the same PC gets a new local address and announces it
- **THEN** the phone follows it without a password prompt

#### Scenario: PC app is too old
- **WHEN** the PC does not answer the phone app's greeting
- **THEN** the phone says StreamPe on the PC needs an update and keeps payments waiting
