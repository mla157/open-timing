# Requirements Document

## Introduction

open-timing is an open-source, community-driven web application for sports timekeeping. It replaces desktop tools such as TriaZeit for clubs that run events like bike time trials, where participants start individually at fixed intervals and finish at a line. The application covers participant self-registration, event and age group administration, start and finish timekeeping (including a mobile-friendly view), result publishing, certificate (Urkunde) generation, and user management. It is delivered as a Docker container that is easy to self-host and configure.

Note: these requirements were reviewed against the TriaZeit 5.1 manual (`ref/Handbuchtriazeit51.pdf`). Requirements 16 to 20 cover the TriaZeit features selected for open-timing: start number checks while typing, keyboard and hardware input, multiple stations with clock synchronization, configurable time resolution, and an outdoor display mode.

## Glossary

- **Open_Timing**: The web application as a whole, comprising the Web_Frontend, the Backend_API, and the Database.
- **Web_Frontend**: The browser-based user interface of Open_Timing.
- **Backend_API**: The server component that exposes application functions over HTTP and enforces authorization.
- **Database**: The persistent store for all Open_Timing data.
- **Organizer**: An authenticated user who creates and manages events.
- **Administrator**: An authenticated user who manages user accounts and instance-wide settings.
- **Timekeeper**: An authenticated user who records start and finish times for an event.
- **Participant**: A person who registers for an event.
- **Event**: A single sports competition with a date, name, location, and set of age groups.
- **Age_Group**: A category defined by an Organizer for an Event, with a name, a gender filter, and a range of ages or birth years.
- **Registration**: A Participant's entry for an Event, including personal data and the assigned Age_Group.
- **Start_List**: The ordered list of Registrations with an assigned start time and start number.
- **Time_Record**: A timestamped start or finish entry linked to a Registration.
- **Result**: The computed elapsed time and ranking of a Registration for an Event.
- **Results_Page**: The public web page that shows published Results for an Event.
- **Certificate**: A PDF document (Urkunde) showing a Participant's name, Event, rank, and time.
- **Access_Password**: An optional password set by an Organizer to restrict access to a Results_Page.
- **Self_Registration_Form**: The public web form where a Participant registers for an Event.
- **Container_Image**: The Docker image that packages Open_Timing for self-hosting.
- **Timekeeping_View**: The Web_Frontend view in which a Timekeeper records Time_Records for an Event.
- **Start_Number_Input**: The input field of the Timekeeping_View in which a Timekeeper enters the start number for the next Time_Record.
- **Record_Type**: The type of Time_Record that the Timekeeping_View currently records, either "start" or "finish", as selected by the Timekeeper.
- **Unassigned_Time_Record**: A Time_Record that is not yet linked to a Registration and that a Timekeeper can later assign by start number.
- **Max_Records_Per_Number**: An Organizer-configured maximum number of Time_Records of one Record_Type per start number in an Event.
- **Recording_Key**: A keyboard key, F5 by default, that records a Time_Record without moving keyboard focus, so that an external USB push-button emulating that key can trigger time recording.
- **Transponder_Code**: The identifier of an RFID transponder (chip) assigned to a Registration.
- **Transponder_Mode**: A mode of the Timekeeping_View in which input terminated by Enter is interpreted as a Transponder_Code from a USB RFID reader that acts as a keyboard.
- **Station**: A device used by a Timekeeper to record Time_Records, identified by a Station identifier and a name (for example "Start" or "Finish").
- **Clock_Offset**: The measured difference between the server clock and the device clock of a Station.
- **Offset_Uncertainty**: The maximum possible error of a Clock_Offset measurement, computed as half the round-trip time of the measurement request.
- **Sync_Threshold**: The maximum accepted Clock_Offset and Offset_Uncertainty, 100 milliseconds by default.
- **Record_Identifier**: A unique identifier that the Web_Frontend generates for each Time_Record at the moment of recording.
- **Time_Resolution**: The per-Event resolution used for displaying and ranking elapsed times: seconds, tenths of a second, hundredths of a second, or milliseconds (thousandths of a second), with milliseconds as the default.
- **Outdoor_Mode**: A large-font, high-contrast display mode of the Timekeeping_View for use in bright daylight.

## Requirements

### Requirement 1: Participant Self-Registration

**User Story:** As a participant, I want to register myself for an event online, so that I do not need to contact the organizer manually.

#### Acceptance Criteria

1. WHEN an Event has registration open, THE Web_Frontend SHALL display the Self_Registration_Form for that Event without requiring a user account.
2. WHEN a Participant submits the Self_Registration_Form with all required fields valid, THE Backend_API SHALL create a Registration and return a confirmation.
3. IF a required field is missing or invalid, THEN THE Backend_API SHALL reject the submission and return an error message that names each invalid field.
4. WHEN a Registration is created, THE Backend_API SHALL assign the Age_Group whose gender filter and age or birth year range match the Participant's data.
5. IF no Age_Group matches the Participant's data, THEN THE Backend_API SHALL create the Registration with the status "unassigned" and notify the Organizer in the backend.
6. IF the registration deadline of the Event has passed or the participant limit is reached, THEN THE Web_Frontend SHALL display a message that registration is closed and hide the Self_Registration_Form.
7. IF a Registration with the same first name, last name, and birth date already exists for the Event, THEN THE Backend_API SHALL reject the submission as a duplicate.
8. WHERE the Organizer enables email confirmation, THE Backend_API SHALL send a confirmation email to the Participant after a successful Registration.
9. IF sending the confirmation email fails after a Registration is created, THEN THE Backend_API SHALL keep the Registration valid.
10. IF sending the confirmation email fails after a Registration is created, THEN THE Backend_API SHALL log the email failure with the Registration identifier and the error reason.

### Requirement 2: Event Management

**User Story:** As an organizer, I want to create and configure events, so that I can run competitions with my own rules.

#### Acceptance Criteria

1. WHEN an Organizer submits a valid event form, THE Backend_API SHALL create an Event with name, date, location, registration deadline, and optional participant limit.
2. THE Backend_API SHALL allow an Organizer to edit and delete only the Events the Organizer owns or has been granted access to.
3. WHEN an Organizer opens or closes registration for an Event, THE Backend_API SHALL apply the change immediately to the Self_Registration_Form.
4. WHEN an Organizer deletes an Event that contains Registrations, THE Web_Frontend SHALL request explicit confirmation before THE Backend_API deletes the Event and its data.
5. THE Backend_API SHALL support an Event type "individual time trial" in which each Participant starts separately at a defined start time.
6. WHERE the Organizer configures a start interval, THE Backend_API SHALL assign start times to the Start_List at that interval.

### Requirement 3: Age Group Definition

**User Story:** As an organizer, I want to define age groups for each event, so that results are ranked in the categories my club uses.

#### Acceptance Criteria

1. WHEN an Organizer creates an Age_Group, THE Backend_API SHALL store its name, gender filter, and minimum and maximum age or birth year.
2. IF the minimum value of an Age_Group is greater than its maximum value, THEN THE Backend_API SHALL reject the Age_Group with a validation error.
3. IF two Age_Groups of the same Event with the same gender filter have overlapping ranges, THEN THE Backend_API SHALL warn the Organizer about the overlap before saving.
4. WHEN an Organizer changes the Age_Groups of an Event, THE Backend_API SHALL reassign all Registrations of that Event to the matching Age_Group.
5. WHERE the Organizer selects an Age_Group template, THE Backend_API SHALL create the Age_Groups of the template for the Event, which the Organizer can then edit.
6. WHERE the Organizer defines the age basis, THE Backend_API SHALL compute age either from the Event date or from the Event year, as configured.
7. WHEN the Backend_API computes the age of a Participant, THE Backend_API SHALL apply the age basis configured for the Event as the default.

### Requirement 4: Registration Management

**User Story:** As an organizer, I want to manage registrations in a backend, so that I can correct data, add late entries, and prepare the start list.

#### Acceptance Criteria

1. THE Web_Frontend SHALL display all Registrations of an Event to an Organizer in a searchable and sortable table.
2. WHEN an Organizer creates or edits a Registration, THE Backend_API SHALL validate the data using the same rules as the Self_Registration_Form.
3. WHEN an Organizer deletes a Registration, THE Backend_API SHALL remove the Registration and its Time_Records after the Organizer confirms.
4. WHEN an Organizer generates a Start_List, THE Backend_API SHALL assign a unique start number and a start time to each Registration according to the selected order (random, by registration time, or manual).
5. WHEN an Organizer imports Registrations from a CSV file, THE Backend_API SHALL create valid rows as Registrations and return a report listing each rejected row with its reason.
6. WHEN an Organizer exports Registrations, THE Backend_API SHALL provide a CSV file containing all Registration fields.
7. WHEN an Organizer prints the Start_List, THE Web_Frontend SHALL provide a print-optimized view of the Start_List.
8. WHEN an Organizer regenerates a Start_List, THE Backend_API SHALL assign a start number and a start time only to Registrations that have no assigned start number and start time.
9. WHEN an Organizer regenerates a Start_List, THE Backend_API SHALL keep all previously assigned start numbers and start times unchanged.

### Requirement 5: Start and Finish Timekeeping

**User Story:** As a timekeeper, I want to record start and finish times at the event, so that results can be calculated accurately.

#### Acceptance Criteria

1. WHEN a Timekeeper records a start for a Registration, THE Backend_API SHALL store a Time_Record of type "start" whose time is the device timestamp at the moment of the tap, corrected by the measured Clock_Offset, at a resolution of 1 millisecond.
2. WHEN a Timekeeper records a finish for a Registration, THE Backend_API SHALL store a Time_Record of type "finish" whose time is the device timestamp at the moment of the tap, corrected by the measured Clock_Offset, at a resolution of 1 millisecond.
3. WHEN a Timekeeper records a finish without a specific Registration, THE Backend_API SHALL store an unassigned finish Time_Record that the Timekeeper can assign to a Registration later by start number.
4. WHERE the Event uses scheduled start times, THE Backend_API SHALL use the scheduled start time as the start of the Time_Record unless the Timekeeper overrides it.
5. WHEN a Timekeeper corrects or deletes a Time_Record, THE Backend_API SHALL keep an audit entry with the previous value, the user, and the change time.
6. THE Backend_API SHALL calculate the Result of a Registration as the finish time minus the start time.
7. IF a Registration has a finish Time_Record but no start Time_Record, THEN THE Backend_API SHALL mark the Result as "incomplete".
8. WHEN a Timekeeper marks a Registration as DNS, DNF, or DSQ, THE Backend_API SHALL exclude that Registration from the ranking and show the status in the Results.
9. WHEN a Time_Record is stored, THE Web_Frontend SHALL show the same Time_Record to all other connected Timekeepers within 2 seconds under normal network conditions.
10. WHEN the Backend_API receives a Time_Record, THE Backend_API SHALL store the server receive time of the Time_Record as audit data.
11. THE Backend_API SHALL calculate Results from the corrected device time of Time_Records and not from the server receive time.

### Requirement 6: Mobile-Friendly Timekeeping View

**User Story:** As a timekeeper, I want a timekeeping view that works well on my phone, so that I can record times at the start and finish lines.

#### Acceptance Criteria

1. THE Web_Frontend SHALL render the timekeeping view without horizontal scrolling on screens with a width of 360 pixels or more.
2. THE Web_Frontend SHALL provide touch targets of at least 44 by 44 CSS pixels for the start and finish actions.
3. WHEN a Timekeeper taps the finish action, THE Web_Frontend SHALL show the recorded time within 200 milliseconds.
4. IF the network connection is lost, THEN THE Web_Frontend SHALL store Time_Records locally on the device and display an offline indicator.
5. WHEN the network connection is restored, THE Web_Frontend SHALL upload locally stored Time_Records to the Backend_API in the order they were recorded.
6. WHEN a Time_Record is created offline, THE Web_Frontend SHALL assign the device timestamp at the moment of the tap, corrected by the most recently measured Clock_Offset, and mark the Time_Record with the source "offline".
7. WHERE the Timekeeper selects the countdown mode, THE Web_Frontend SHALL display the time remaining until the next scheduled start.

### Requirement 7: Results Calculation and Publishing

**User Story:** As an organizer, I want to publish results when the event is finished, so that participants can view them online.

#### Acceptance Criteria

1. WHEN Time_Records change, THE Backend_API SHALL recalculate the Results and rankings of the Event.
2. THE Backend_API SHALL rank Registrations overall and within each Age_Group by ascending elapsed time.
3. IF two Registrations have identical elapsed times, THEN THE Backend_API SHALL assign them the same rank.
4. WHEN an Organizer publishes the Results of an Event, THE Backend_API SHALL make the Results_Page of the Event available at a stable public URL.
5. WHEN an Organizer unpublishes the Results of an Event, THE Backend_API SHALL remove public access to the Results_Page.
6. THE Results_Page SHALL show rank, start number, name, Age_Group, and elapsed time for each Registration, filterable by Age_Group.
7. WHEN an Organizer exports Results, THE Backend_API SHALL provide the Results as a CSV file and as a PDF file.
8. THE Results_Page SHALL render without horizontal scrolling on screens with a width of 360 pixels or more.
9. WHERE the Organizer enables the display option, THE Results_Page SHALL show participant names in abbreviated form to limit personal data exposure.
10. WHEN the Backend_API ranks the Registration that follows a group of Registrations with identical elapsed times, THE Backend_API SHALL assign a rank equal to the rank of the tied group plus the number of Registrations in the tied group (standard competition ranking, for example 1, 1, 3).

### Requirement 8: Password-Protected Results Page

**User Story:** As an organizer, I want to optionally protect the results page with a password, so that only the intended audience can view results.

#### Acceptance Criteria

1. WHERE the Organizer sets an Access_Password for an Event, THE Backend_API SHALL require the Access_Password before it returns Results or generates a Certificate for that Event.
2. WHEN a visitor enters the correct Access_Password, THE Backend_API SHALL grant access to the Results_Page for the duration of the browser session.
3. IF a visitor enters an incorrect Access_Password, THEN THE Backend_API SHALL deny access and return an error message that does not disclose the correct password.
4. IF more than 5 incorrect Access_Password attempts from the same client address occur within 10 minutes, THEN THE Backend_API SHALL reject further attempts from that address for 10 minutes.
5. THE Backend_API SHALL store the Access_Password only as a salted hash produced by a password hashing algorithm designed for password storage.
6. WHEN an Organizer removes the Access_Password, THE Backend_API SHALL make the Results_Page publicly accessible if the Results are published.
7. WHILE the Results of an Event are unpublished, THE Results_Page SHALL show a "not yet published" state independent of whether an Access_Password is set.

### Requirement 9: Certificate (Urkunde) Generation

**User Story:** As a participant, I want to generate a certificate from the published results page, so that I get a document of my achievement.

#### Acceptance Criteria

1. WHILE the Results of an Event are published, THE Results_Page SHALL provide a "Generate certificate" action for each Registration with a valid Result.
2. WHEN a visitor selects the "Generate certificate" action, THE Backend_API SHALL generate a PDF Certificate containing the Participant name, Event name, Event date, overall rank, Age_Group rank, and elapsed time.
3. WHEN a Certificate is generated, THE Backend_API SHALL return the PDF within 5 seconds under normal load.
4. WHERE the Organizer uploads a certificate template with a logo or background image, THE Backend_API SHALL render the Certificate using that template.
5. WHERE the Organizer configures certificate text, THE Backend_API SHALL render the configured text with placeholders replaced by the Participant's values.
6. IF a Registration has the status DNS, DNF, DSQ, or "incomplete", THEN THE Results_Page SHALL not offer the Certificate action for that Registration.
7. WHERE the Organizer disables certificates for an Event, THE Results_Page SHALL hide the Certificate action.
8. WHEN an Organizer requests it, THE Backend_API SHALL generate the Certificates of all ranked Registrations of an Event as one combined PDF.

### Requirement 10: User Management and Authentication

**User Story:** As an administrator, I want to manage user accounts and roles, so that only authorized people can manage events and record times.

#### Acceptance Criteria

1. WHEN an Administrator creates a user, THE Backend_API SHALL store the user with an email address, a display name, and one or more roles from Administrator, Organizer, and Timekeeper.
2. THE Backend_API SHALL require authentication for all backend functions.
3. WHEN a user logs in with valid credentials, THE Backend_API SHALL create a session that expires after a configurable inactivity period.
4. IF a user submits invalid credentials, THEN THE Backend_API SHALL return a generic error message that does not reveal whether the email address exists.
5. IF more than 5 failed login attempts occur for the same account within 10 minutes, THEN THE Backend_API SHALL lock the login for that account for 10 minutes.
6. THE Backend_API SHALL store user passwords only as salted hashes produced by a password hashing algorithm designed for password storage.
7. WHEN an Administrator deactivates a user, THE Backend_API SHALL end all sessions of that user and reject further logins.
8. WHEN an Organizer grants a Timekeeper access to an Event, THE Backend_API SHALL permit that Timekeeper to record Time_Records for that Event only.
9. WHEN a user requests a password reset, THE Backend_API SHALL send a single-use reset link that expires after 60 minutes.
10. WHEN Open_Timing starts for the first time with an empty Database, THE Web_Frontend SHALL guide the operator through creating the first Administrator account.
11. IF an authenticated user requests a backend function that the role of the user does not permit, THEN THE Backend_API SHALL reject the request with HTTP status 403.

### Requirement 11: Self-Hosting and Docker Deployment

**User Story:** As a club member who hosts the application, I want to run open-timing in a Docker container with minimal configuration, so that setup is simple.

#### Acceptance Criteria

1. THE Container_Image SHALL contain the Web_Frontend and the Backend_API and start with a single `docker run` or `docker compose up` command.
2. THE Open_Timing SHALL read all configuration from environment variables, with documented default values for every optional setting.
3. IF a required configuration value is missing or invalid at startup, THEN THE Open_Timing SHALL stop and log a message that names the affected setting.
4. THE Open_Timing SHALL store all persistent data in a data directory or Database connection whose location the operator configures.
5. THE Open_Timing SHALL provide a default setup that uses an embedded file-based Database and requires no external database service.
6. THE Open_Timing SHALL provide an HTTP health check endpoint that reports whether the Backend_API and the Database are reachable.
7. WHEN a new version of the Container_Image starts with data from an older version, THE Open_Timing SHALL migrate the Database schema automatically and keep existing data.
8. THE Container_Image SHALL be published for the linux/amd64 and linux/arm64 platforms.
9. THE Open_Timing SHALL provide a documented backup and restore procedure for all persistent data.
10. WHERE the operator configures SMTP settings, THE Backend_API SHALL use them to send emails.
11. THE Open_Timing SHALL run as a non-root user inside the Container_Image.
12. THE Container_Image SHALL expose the persistent data directory as a path that the operator can mount as a Docker volume.

### Requirement 12: Security and Privacy

**User Story:** As an operator, I want the application to protect personal data, so that I can run events in compliance with data protection rules.

#### Acceptance Criteria

1. THE Open_Timing SHALL serve all pages and API responses over HTTPS when deployed behind a TLS-terminating reverse proxy, and SHALL document the reverse proxy configuration.
2. THE Backend_API SHALL validate and sanitize all input at the API boundary.
3. THE Self_Registration_Form SHALL display a configurable privacy notice and require explicit consent before submission.
4. WHEN an Organizer deletes a Registration, THE Backend_API SHALL delete the personal data of the Participant from the Database.
5. WHEN an Administrator triggers data anonymization for an Event, THE Backend_API SHALL replace Participant names and contact data in that Event with anonymized values and keep the Results.
6. THE Backend_API SHALL protect the Self_Registration_Form against automated submissions by applying rate limiting per client address.
7. THE Backend_API SHALL log authentication events and administrative changes with user, action, and timestamp.
8. WHEN the Backend_API anonymizes an Event, THE Backend_API SHALL keep the elapsed time, overall rank, Age_Group rank, and status of every Result of that Event unchanged.
9. WHEN the Backend_API anonymizes an Event, THE Backend_API SHALL keep each Result linked to the anonymized identifier of the corresponding Participant.

### Requirement 13: Internationalization and Accessibility

**User Story:** As a user, I want to use the application in my language and with assistive technologies, so that everyone in the club can use it.

#### Acceptance Criteria

1. THE Web_Frontend SHALL provide the user interface in German and English.
2. WHEN a visitor opens the Web_Frontend, THE Web_Frontend SHALL select the language from the browser preference and allow the visitor to change it.
3. THE Web_Frontend SHALL load all user-visible texts from translation files so that the community can add further languages without code changes.
4. THE Web_Frontend SHALL conform to WCAG 2.1 level AA for the Self_Registration_Form and the Results_Page.
5. THE Backend_API SHALL format dates, times, and numbers according to the selected language and display elapsed times at the Time_Resolution configured for the Event.
6. IF the browser language preference is neither German nor English, THEN THE Web_Frontend SHALL display the user interface in German.

### Requirement 14: Open-Source Project and Community

**User Story:** As a community member, I want open-timing to be a well-documented open-source project, so that I can use, adapt, and contribute to it.

#### Acceptance Criteria

1. THE Open_Timing repository SHALL contain an OSI-approved open-source license file.
2. THE Open_Timing repository SHALL contain a README with quick-start instructions for self-hosting, a contribution guide, and a code of conduct.
3. THE Open_Timing repository SHALL contain an automated build and test pipeline that runs on every pull request.
4. THE Backend_API SHALL provide a machine-readable API description in the OpenAPI format.
5. THE Open_Timing repository SHALL document all configuration environment variables with their purpose, type, and default value.
6. WHEN commits following the Conventional Commits format are merged into the main branch, THE release pipeline SHALL maintain a release pull request with the next semantic version and a generated changelog (release-please).
7. WHEN a release pull request is merged, THE release pipeline SHALL create a Git tag and a GitHub Release for the new version.
8. WHEN a GitHub Release is created, THE release pipeline SHALL publish the Container_Image to Docker Hub for linux/amd64 and linux/arm64, tagged with the full version, the major.minor version, and "latest".
9. WHEN a GitHub Release is created, THE release pipeline SHALL attach the build artifacts (the compiled Backend_API and Web_Frontend bundle as an archive, with a SHA-256 checksum file) to the GitHub Release.
10. THE release pipeline SHALL read Docker Hub credentials only from repository secrets.

### Requirement 15: Data Import and Export Serialization

**User Story:** As an organizer, I want to import and export registrations and results in a documented format, so that I can move data between events and other tools.

#### Acceptance Criteria

1. THE Backend_API SHALL parse Registration CSV files according to a documented column specification.
2. THE Backend_API SHALL provide a Registration CSV printer that writes Registrations in the documented column specification.
3. IF a CSV file contains an invalid encoding or an unknown column header, THEN THE Backend_API SHALL reject the file with a descriptive error.
4. FOR ALL valid Registration sets, parsing the output of the Registration CSV printer and then printing the parsed result SHALL produce an equivalent Registration set (round-trip property).
5. THE Backend_API SHALL provide an Event export in JSON containing Event settings, Age_Groups, Registrations, and Time_Records, and an import function for the same JSON format.
6. FOR ALL valid Events, importing the JSON export of an Event and exporting it again SHALL produce an equivalent JSON document (round-trip property).

### Requirement 16: Start Number Checks While Typing

**User Story:** As a timekeeper, I want to see who a start number belongs to and how often it was already recorded while I type it, so that I catch typing errors such as swapped digits before I record a time.

#### Acceptance Criteria

1. WHILE a Timekeeper types a start number in the Start_Number_Input, THE Web_Frontend SHALL display the name of the Participant whose Registration has that start number in the Event within 200 milliseconds after each keystroke.
2. IF the start number in the Start_Number_Input is not assigned to any Registration of the Event, THEN THE Web_Frontend SHALL display a visual warning next to the Start_Number_Input.
3. WHERE the Timekeeper enables acoustic warnings, IF the start number in the Start_Number_Input is not assigned to any Registration of the Event, THEN THE Web_Frontend SHALL play a warning sound.
4. WHILE a Timekeeper types a start number in the Start_Number_Input, THE Web_Frontend SHALL display the number of Time_Records of the current Record_Type already stored for that start number.
5. WHERE the Organizer configures a Max_Records_Per_Number for an Event, IF the number of stored Time_Records of the current Record_Type for the start number in the Start_Number_Input is equal to or greater than the Max_Records_Per_Number, THEN THE Web_Frontend SHALL display a visual warning that the maximum is reached.
6. WHERE the Organizer configures a Max_Records_Per_Number for an Event, IF a Timekeeper records a Time_Record that exceeds the Max_Records_Per_Number for a start number, THEN THE Backend_API SHALL store the Time_Record and flag the Time_Record for review by the Organizer.
7. THE Backend_API SHALL use a Max_Records_Per_Number of 1 per Record_Type for Events of type "individual time trial" until the Organizer configures a different value.

### Requirement 17: Keyboard and Hardware Input

**User Story:** As a timekeeper, I want to operate the timekeeping view entirely by keyboard, push-button, or RFID reader, so that I can record times quickly and with external hardware.

#### Acceptance Criteria

1. WHILE the Timekeeping_View is active, THE Web_Frontend SHALL enter typed digits into the Start_Number_Input.
2. WHEN the Timekeeper presses Enter while the Start_Number_Input contains a start number, THE Web_Frontend SHALL record a Time_Record of the current Record_Type for that start number and clear the Start_Number_Input.
3. WHEN the Timekeeper presses Enter while the Start_Number_Input is empty, THE Web_Frontend SHALL record an Unassigned_Time_Record of the current Record_Type.
4. WHEN the Timekeeper presses the Recording_Key, THE Web_Frontend SHALL record a Time_Record of the current Record_Type and keep the keyboard focus on the element that had focus before the key press.
5. WHEN the Recording_Key records a Time_Record while the Start_Number_Input contains a start number, THE Web_Frontend SHALL link the Time_Record to that start number and clear the Start_Number_Input.
6. WHEN the Recording_Key records a Time_Record while the Start_Number_Input is empty, THE Web_Frontend SHALL record the Time_Record as an Unassigned_Time_Record.
7. WHERE the Timekeeper configures a different Recording_Key on a device, THE Web_Frontend SHALL use the configured key on that device instead of F5.
8. THE Web_Frontend SHALL provide keyboard access to every action of the Timekeeping_View, including switching the Record_Type and assigning Unassigned_Time_Records.
9. WHEN an Organizer assigns a Transponder_Code to a Registration, THE Backend_API SHALL store the Transponder_Code with the Registration.
10. IF an Organizer assigns a Transponder_Code that is already assigned to another Registration of the same Event, THEN THE Backend_API SHALL reject the assignment with a validation error that names the other Registration.
11. WHILE Transponder_Mode is active, WHEN the focused input of the Timekeeping_View receives a character sequence terminated by Enter, THE Web_Frontend SHALL record a Time_Record of the current Record_Type with that character sequence as the Transponder_Code.
12. WHEN the Backend_API stores a Time_Record with a Transponder_Code, THE Backend_API SHALL link the Time_Record to the Registration of the Event that has that Transponder_Code.
13. IF a Time_Record contains a Transponder_Code that matches no Registration of the Event, THEN THE Backend_API SHALL store the Time_Record as an Unassigned_Time_Record and keep the Transponder_Code with the Time_Record.
14. WHERE the Organizer configures a transponder read interval, IF the same Transponder_Code is read again for the same Record_Type within that interval, THEN THE Backend_API SHALL discard the repeated read and keep the first Time_Record.
15. WHERE the Timekeeper enables the acoustic signal, WHEN a Time_Record is recorded, THE Web_Frontend SHALL play a confirmation sound.
16. THE Backend_API SHALL include the Transponder_Code as a column in the documented Registration CSV column specification of Requirement 15.

### Requirement 18: Multiple Stations and Clock Synchronization

**User Story:** As an organizer, I want several timekeepers to record times on different devices at the same time with synchronized clocks, so that start and finish times from different stations are comparable.

#### Acceptance Criteria

1. THE Backend_API SHALL accept Time_Records for the same Event from multiple Stations at the same time.
2. THE Backend_API SHALL store the Station identifier with each Time_Record.
3. WHEN a Timekeeper opens the Timekeeping_View on a device for the first time, THE Web_Frontend SHALL request a Station name and store the Station identifier and Station name on the device.
4. WHILE the Web_Frontend is connected to the Backend_API, THE Web_Frontend SHALL measure the Clock_Offset and the Offset_Uncertainty at intervals of at most 60 seconds.
5. WHEN the Web_Frontend creates a Time_Record on a device, whether online, offline, by tap, by keyboard, or from a Transponder_Code, THE Web_Frontend SHALL apply the most recently measured Clock_Offset to the device timestamp of that Time_Record.
6. WHEN the Backend_API stores a Time_Record created on a device, THE Backend_API SHALL store the raw device timestamp, the applied Clock_Offset, and the Offset_Uncertainty with the Time_Record.
7. IF the measured Clock_Offset exceeds the Sync_Threshold, THEN THE Web_Frontend SHALL display a clock synchronization warning in the Timekeeping_View.
8. IF the measured Offset_Uncertainty exceeds the Sync_Threshold, THEN THE Web_Frontend SHALL display a clock synchronization warning in the Timekeeping_View.
9. IF no Clock_Offset measurement has succeeded since the Timekeeping_View was opened, THEN THE Web_Frontend SHALL display a warning that the device clock is not synchronized.
10. WHERE the Organizer configures a Sync_Threshold for an Event, THE Web_Frontend SHALL use the configured Sync_Threshold instead of 100 milliseconds.
11. WHEN the Web_Frontend records a Time_Record, THE Web_Frontend SHALL assign a Record_Identifier to the Time_Record.
12. WHEN the Backend_API receives a Time_Record whose Record_Identifier is already stored, THE Backend_API SHALL keep the stored Time_Record unchanged and return a success response without creating a second Time_Record.
13. FOR ALL sets of Time_Records, uploading the set twice SHALL result in the same stored Time_Records as uploading the set once (idempotence property).
14. IF no Clock_Offset measurement has succeeded when the Web_Frontend creates a Time_Record, THEN THE Web_Frontend SHALL apply a Clock_Offset of 0 milliseconds and mark the Time_Record as "uncorrected".

### Requirement 19: Configurable Time Resolution

**User Story:** As an organizer, I want to choose whether times are shown and ranked in seconds, tenths, hundredths, or milliseconds, so that results match the precision of my timing equipment and the rules of my event.

#### Acceptance Criteria

1. WHEN an Organizer creates or edits an Event, THE Backend_API SHALL store the selected Time_Resolution of seconds, tenths of a second, hundredths of a second, or milliseconds for the Event.
2. WHEN an Organizer creates an Event without selecting a Time_Resolution, THE Backend_API SHALL set the Time_Resolution of the Event to milliseconds.
3. THE Backend_API SHALL store Time_Records at the full recorded resolution of 1 millisecond independent of the Time_Resolution of the Event.
4. WHEN the Backend_API calculates a Result, THE Backend_API SHALL compute the elapsed time from the full-resolution Time_Records and then truncate the elapsed time toward zero to the Time_Resolution of the Event.
5. THE Backend_API SHALL rank Registrations by the truncated elapsed time.
6. IF two Registrations have identical truncated elapsed times at the Time_Resolution of the Event, THEN THE Backend_API SHALL treat the Registrations as tied according to criteria 7.3 and 7.10.
7. WHEN an Organizer changes the Time_Resolution of an Event, THE Backend_API SHALL recalculate the Results and rankings of the Event.
8. THE Backend_API SHALL use the truncated elapsed time at the Time_Resolution of the Event on the Results_Page, in Result exports, and on Certificates.
9. FOR ALL elapsed times t and Time_Resolutions r, the truncated elapsed time SHALL be less than or equal to t and greater than t minus r, and for r equal to 1 millisecond the truncated elapsed time SHALL equal t (invariant property).
10. THE Open_Timing documentation SHALL describe the truncation rule used for displaying and ranking elapsed times.

### Requirement 20: Outdoor Readability Mode

**User Story:** As a timekeeper, I want a large-font, high-contrast mode in the timekeeping view, so that I can read the screen in bright sunlight at the start or finish line.

#### Acceptance Criteria

1. WHEN the Timekeeper toggles Outdoor_Mode, THE Web_Frontend SHALL switch the Timekeeping_View between Outdoor_Mode and the normal display.
2. WHILE Outdoor_Mode is active, THE Web_Frontend SHALL display text and controls of the Timekeeping_View with a contrast ratio of at least 7:1.
3. WHILE Outdoor_Mode is active, THE Web_Frontend SHALL scale the current time display and the Start_Number_Input to fill the width of the screen.
4. WHILE Outdoor_Mode is active, THE Web_Frontend SHALL render the Timekeeping_View without horizontal scrolling on screens with a width of 360 pixels or more.
5. WHEN the Timekeeper toggles Outdoor_Mode, THE Web_Frontend SHALL store the Outdoor_Mode setting on the device.
6. WHEN the Timekeeper opens the Timekeeping_View on a device, THE Web_Frontend SHALL restore the Outdoor_Mode setting stored on that device.
