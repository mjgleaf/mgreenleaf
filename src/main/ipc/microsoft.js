// SharePoint jobs/equipment, job templates, sign-out and certificate email.
const { ipcMain } = require('electron');
const { logout } = require('../microsoft/auth');
const { fetchLeadList, fetchEquipmentForJob } = require('../microsoft/sharepoint');
const templates = require('../microsoft/job-templates');
const { handleEmailCertificate, getOutbox } = require('../microsoft/certificate-email');
const { loadJobCache, loadTemplatesCache } = require('../storage/caches');

function registerMicrosoftIpc() {
    ipcMain.handle('sharepoint:fetchJobs', fetchLeadList);
    ipcMain.handle('sharepoint:getJobsCache', () => loadJobCache());
    ipcMain.handle('sharepoint:fetchEquipmentForJob', fetchEquipmentForJob);
    ipcMain.handle('sharepoint:logout', async () => logout());

    // Job-assigned certificate templates (shared via SharePoint)
    ipcMain.handle('templates:list', () => templates.fetchJobTemplates());
    ipcMain.handle('templates:listForJob', (event, jobNumber) => templates.fetchTemplatesForJob(jobNumber));
    ipcMain.handle('templates:save', (event, payload) => templates.saveJobTemplate(payload));
    ipcMain.handle('templates:delete', (event, id) => templates.deleteJobTemplate(id));
    ipcMain.handle('templates:getCache', () => loadTemplatesCache());

    ipcMain.handle('email:sendCertificate', handleEmailCertificate);
    ipcMain.handle('email:outbox', () => getOutbox().summary());
    ipcMain.handle('email:flushOutbox', () => getOutbox().flush());
}

module.exports = { registerMicrosoftIpc };
