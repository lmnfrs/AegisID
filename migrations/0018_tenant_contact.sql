-- Contact details shown on the Contact Us page. Entered by a tenant admin; all optional.
ALTER TABLE tenants ADD COLUMN contact_email TEXT;
ALTER TABLE tenants ADD COLUMN contact_phone TEXT;
ALTER TABLE tenants ADD COLUMN contact_url TEXT;
ALTER TABLE tenants ADD COLUMN contact_note TEXT;
