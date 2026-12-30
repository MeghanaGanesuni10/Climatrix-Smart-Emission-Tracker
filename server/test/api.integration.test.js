import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { ensureOfficialFactors } from '../src/utils/factors.js';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'integration-test-secret-do-not-use-in-production';
process.env.CLIENT_URL = 'http://localhost:5173';
const mongo = await MongoMemoryServer.create();
process.env.MONGO_URI = mongo.getUri();
process.env.MONGO_DB_NAME = 'carbontrack_test';
const { app } = await import('../src/server.js');
await mongoose.connect(process.env.MONGO_URI, { dbName: process.env.MONGO_DB_NAME });
await ensureOfficialFactors();
const User = (await import('../src/models/User.js')).default;
const TeamInvitation = (await import('../src/models/TeamInvitation.js')).default;

test('auth, org isolation, emissions, calculation trace, import duplicates and exports work end to end', async (t) => {
  t.after(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  const first = request.agent(app);
  const registration = await first.post('/api/auth/register').send({
    name: 'Test Admin', organizationName: 'Test Organization', email: 'admin@example.test', password: 'test-password-123',
    industry: 'Technology', organizationType: 'company', country: 'India', state: 'Karnataka', city: 'Bengaluru',
    reportingFrequency: 'quarterly', reportingPeriodStartMonth: 7
  }).expect(201);
  assert.equal(registration.body.user.role, 'admin');
  await first.get('/api/auth/me').expect(200);
  await first.get('/api/health').expect(200, { status: 'ok', database: 'connected' });

  const record = { category: 'Electricity', subtype: 'grid', consumption: 1000, unit: 'kWh', date: '2025-07-01', description: 'July power bill' };
  const created = await first.post('/api/emissions').send(record).expect(201);
  assert.equal(created.body.emissions, 675);
  assert.equal(created.body.verificationStatus, 'unverified');
  assert.equal(created.body.status, 'submitted');
  assert.equal(created.body.factorSnapshot.version, 'CEA-22.0');
  await first.post('/api/emissions').send(record).expect(409);

  const pendingDashboard = await first.get('/api/dashboard?year=2025').expect(200);
  assert.equal(pendingDashboard.body.totalEmissions, 0);
  assert.equal(pendingDashboard.body.pendingRecordCount, 1);
  await first.get('/api/reports/summary?year=2025').expect(200).then((response) => {
    assert.equal(response.body.totalKgCO2e, 0);
    assert.equal(response.body.pendingRecords, 1);
    assert.equal(response.body.pendingEstimatedKgCO2e, 675);
  });
  const manager = await User.create({
    name: 'Second Admin', email: 'second@example.test', passwordHash: await bcrypt.hash('second-password-123', 10),
    organization: registration.body.user.organization.id, role: 'admin'
  });
  const second = request.agent(app);
  await second.post('/api/auth/login').send({ email: manager.email, password: 'second-password-123' }).expect(200);
  await first.patch(`/api/emissions/${created.body._id}/review`).send({ decision: 'approved' }).expect(403);
  await second.patch(`/api/emissions/${created.body._id}/review`).send({ decision: 'approved' }).expect(200);

  const page = await first.get('/api/emissions?page=1&limit=10').expect(200);
  assert.equal(page.body.total, 1);
  const trace = await first.get(`/api/emissions/${created.body._id}/calculation`).expect(200);
  assert.equal(trace.body.emissionsKgCO2e, 675);
  assert.equal(trace.body.factor.sourceDocument, 'CO2 Baseline Database for the Indian Power Sector, Version 22.0, Table S');

  const dashboard = await first.get('/api/dashboard?year=2025').expect(200);
  assert.equal(dashboard.body.totalEmissions, 675);
  assert.equal(dashboard.body.scopes['Scope 2'], 675);
  assert.equal(dashboard.body.comparison.previousYear, 2024);
  assert.equal(dashboard.body.comparison.previousEmissions, 0);
  assert.equal(dashboard.body.comparison.changePercent, null);

  await first.patch('/api/profile').send({ name: 'Test Admin Updated', profileImageUrl: 'https://example.test/profile.png' }).expect(200);
  const profile = await first.get('/api/profile').expect(200);
  assert.equal(profile.body.name, 'Test Admin Updated');
  await first.patch('/api/organization').send({ industry: 'Technology', state: 'Karnataka', reportingCurrency: 'INR' }).expect(200);
  const organization = await first.get('/api/organization').expect(200);
  assert.equal(organization.body.state, 'Karnataka');
  assert.equal(organization.body.industry, 'Technology');
  assert.equal(organization.body.reportingFrequency, 'quarterly');
  assert.equal(organization.body.reportingPeriodStartMonth, 7);

  const proposal = await first.post('/api/factors').send({
    category: 'Fuel', subtype: 'petrol', label: 'Test sourced petrol factor', country: 'India', region: 'Karnataka',
    value: 0.85, unit: 'L', factorUnit: 'kg CO2e/L', scope: 'Scope 1', method: 'direct-combustion',
    sourceOrganization: 'Test source', sourceDocument: 'Test emissions guide', sourceUrl: 'https://example.test/factors',
    publicationVersion: 'TEST-1', reportingYear: '2025', applicableFrom: '2025-04-01', applicableTo: '2026-03-31'
  }).expect(201);
  await first.patch(`/api/factors/${proposal.body.factor._id}/review`).send({ decision: 'approved' }).expect(403);
  await second.patch(`/api/factors/${proposal.body.factor._id}/review`).send({ decision: 'approved' }).expect(200);
  const regional = await first.post('/api/emissions').send({ category: 'Fuel', subtype: 'petrol', consumption: 100, unit: 'L', date: '2025-07-03' }).expect(201);
  assert.equal(regional.body.emissions, 85);
  assert.equal(regional.body.region, 'Karnataka');
  await second.patch(`/api/emissions/${regional.body._id}/review`).send({ decision: 'approved' }).expect(200);
  await first.patch(`/api/organization/users/${manager.id}/role`).send({ role: 'manager' }).expect(200);
  const members = await first.get('/api/organization/users').expect(200);
  assert.equal(members.body.find((user) => user._id === manager.id).role, 'manager');

  const invitation = await first.post('/api/team/invitations').send({
    name: 'New Analyst', email: 'new-analyst@example.test', role: 'analyst', department: 'Operations'
  }).expect(201);
  assert.match(invitation.body.inviteUrl, /\/accept-invitation\?token=/);
  const inviteToken = new URL(invitation.body.inviteUrl).searchParams.get('token');
  assert.ok(inviteToken);
  const renewed = await first.post(`/api/team/invitations/${invitation.body.invitation.id}/resend`).expect(200);
  const renewedToken = new URL(renewed.body.inviteUrl).searchParams.get('token');
  await first.get(`/api/auth/invitations/${inviteToken}`).expect(404);
  await first.get(`/api/auth/invitations/${renewedToken}`).expect(200).then((response) => {
    assert.equal(response.body.organization, 'Test Organization');
    assert.equal(response.body.email, 'new-analyst@example.test');
    assert.equal(response.body.department, 'Operations');
  });
  const invitee = request.agent(app);
  const accepted = await invitee.post(`/api/auth/invitations/${renewedToken}/accept`).send({
    name: 'New Analyst', password: 'analyst-password-123', confirmPassword: 'analyst-password-123'
  }).expect(201);
  assert.equal(accepted.body.user.role, 'analyst');
  assert.equal(accepted.body.user.organization.id, registration.body.user.organization.id);
  await invitee.post(`/api/auth/invitations/${renewedToken}/accept`).send({ name: 'Repeat', password: 'analyst-password-123', confirmPassword: 'analyst-password-123' }).expect(404);
  await invitee.get(`/api/auth/invitations/${renewedToken}`).expect(410);
  await first.get('/api/auth/invitations/not-a-real-token').expect(404);
  const revokedInvite = await first.post('/api/team/invitations').send({ email: 'revoked@example.test', role: 'viewer' }).expect(201);
  const revokedToken = new URL(revokedInvite.body.inviteUrl).searchParams.get('token');
  await first.post(`/api/team/invitations/${revokedInvite.body.invitation.id}/revoke`).expect(200);
  await first.get(`/api/auth/invitations/${revokedToken}`).expect(410);
  const expiredInvite = await first.post('/api/team/invitations').send({ email: 'expired@example.test', role: 'viewer' }).expect(201);
  const expiredToken = new URL(expiredInvite.body.inviteUrl).searchParams.get('token');
  await TeamInvitation.updateOne({ _id: expiredInvite.body.invitation.id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  await first.get(`/api/auth/invitations/${expiredToken}`).expect(410);
  const invitedMember = accepted.body.user.id;
  const departmentRecord = await invitee.post('/api/emissions').send({ category: 'Electricity', subtype: 'grid', consumption: 10, unit: 'kWh', date: '2025-07-05' }).expect(201);
  assert.equal(departmentRecord.body.department, 'Operations');
  await first.patch(`/api/emissions/${departmentRecord.body._id}/review`).send({ decision: 'needs-correction', comment: 'Attach the utility statement.' }).expect(200);
  await invitee.put(`/api/emissions/${departmentRecord.body._id}`).send({ category: 'Electricity', subtype: 'grid', consumption: 10, unit: 'kWh', date: '2025-07-05', description: 'Utility bill', department: 'Operations' }).expect(200).then((response) => assert.equal(response.body.status, 'submitted'));
  await first.patch(`/api/emissions/${departmentRecord.body._id}/review`).send({ decision: 'rejected', comment: 'Supporting document was not provided.' }).expect(200);
  await first.get('/api/emissions?department=Operations').expect(200).then((response) => assert.ok(response.body.some((row) => row._id === departmentRecord.body._id)));
  await first.patch(`/api/team/members/${invitedMember}`).send({ department: 'Facilities' }).expect(200);
  await first.patch(`/api/team/members/${invitedMember}/status`).send({ active: false }).expect(200);
  const disabledLogin = request.agent(app);
  await disabledLogin.post('/api/auth/login').send({ email: 'new-analyst@example.test', password: 'analyst-password-123' }).expect(401);
  await first.patch(`/api/team/members/${invitedMember}/status`).send({ active: true }).expect(200);
  await first.patch(`/api/team/members/${invitedMember}`).send({ role: 'viewer' }).expect(200);
  await first.get('/api/team/members').expect(200).then((response) => {
    assert.equal(response.body.find((user) => user._id === invitedMember).department, 'Facilities');
    assert.equal(response.body.find((user) => user._id === invitedMember).role, 'viewer');
  });
  await invitee.get('/api/team/members').expect(403);

  const imported = await first.post('/api/imports/csv').send({
    fileName: 'duplicate.csv',
    csv: 'date,category,subtype,consumption,unit,description\n2025-07-01,Electricity,grid,1000,kWh,July power bill'
  }).expect(201);
  assert.equal(imported.body.duplicates, 1);
  assert.equal(imported.body.imported, 0);

  await first.get('/api/reports/summary?year=2025').expect(200).then((response) => assert.equal(response.body.totalKgCO2e, 760));
  await first.get('/api/reports/csv?year=2025').expect('Content-Type', /text\/csv/).expect(200);
  await first.get('/api/reports/excel?year=2025').expect('Content-Type', /spreadsheetml/).expect(200);
  await first.get('/api/reports/pdf?year=2025').expect('Content-Type', /application\/pdf/).expect(200);

  await User.findByIdAndUpdate(registration.body.user.id, { role: 'viewer' });
  await first.post('/api/emissions').send({ ...record, date: '2025-07-02' }).expect(403);

  const other = request.agent(app);
  await other.post('/api/auth/register').send({
    name: 'Other Admin', organizationName: 'Other Organization', email: 'other@example.test', password: 'test-password-456'
  }).expect(201);
  await other.get(`/api/emissions/${created.body._id}/calculation`).expect(404);
  await other.patch(`/api/team/members/${invitedMember}`).send({ role: 'admin' }).expect(404);
  await other.get('/api/team/invitations').expect(200, []);
  const isolated = await other.get('/api/emissions?page=1&limit=10').expect(200);
  assert.equal(isolated.body.total, 0);
});
