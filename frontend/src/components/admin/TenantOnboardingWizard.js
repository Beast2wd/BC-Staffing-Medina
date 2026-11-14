import { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Badge } from '../../components/ui/badge';
import { Checkbox } from '../../components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table';
import { 
  Building2, 
  ChevronRight,
  ChevronLeft,
  Check,
  Plus,
  Trash2,
  Loader2,
  Copy,
  FileText,
  Settings,
  Users,
  Building,
  Truck,
  CheckCircle2,
  Eye,
  PartyPopper,
  Key,
  ExternalLink,
  SlidersHorizontal
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { FeatureSwitches } from './TenantFeatures';

const SHIFT_PRESETS = {
  '48_96': { label: '48/96', description: '3 shifts · 2 on / 4 off', cycle: ['A', 'A', 'B', 'B', 'C', 'C'] },
  '24_48': { label: '24/48', description: '3 shifts · 1 on / 2 off', cycle: ['A', 'B', 'C'] },
  '24_72': { label: '24/72', description: '4 shifts · 1 on / 3 off', cycle: ['A', 'B', 'C', 'D'] },
  kelly: { label: 'Kelly (3 shifts)', description: '1 on, 1 off, 1 on, 1 off, 1 on, 4 off', cycle: ['A', 'C', 'A', 'B', 'A', 'B', 'C', 'B', 'C'] },
  '24_24_24_120': { label: '24/24/24/120', description: '4 shifts · 1 on, 1 off, 1 on, 5 off', cycle: ['A', 'B', 'A', 'B', 'C', 'D', 'C', 'D'] },
  custom: { label: 'Custom', description: 'type the cycle day by day', cycle: [] },
};
const shiftLettersFor = (preset, custom) => {
  const cyc = preset === 'custom' ? (custom || '').split(/[,\s]+/).map(x => x.trim().toUpperCase()).filter(x => /^[A-F]$/.test(x)) : SHIFT_PRESETS[preset].cycle;
  return [...new Set(cyc)].sort().length ? [...new Set(cyc)].sort() : ['A'];
};

const STEPS = [
  { id: 'basic', title: 'Basic Info', icon: FileText },
  { id: 'template', title: 'Starting Point', icon: Copy },
  { id: 'structure', title: 'Structure', icon: Building },
  { id: 'features', title: 'Features', icon: SlidersHorizontal },
  { id: 'review', title: 'Review', icon: CheckCircle2 },
  { id: 'success', title: 'Complete', icon: PartyPopper },
];

const TenantOnboardingWizard = ({ isOpen, onClose, onSuccess, existingTenants = [] }) => {
  const { api, login } = useAuth();
  const navigate = useNavigate();
  const [currentStep, setCurrentStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [impersonating, setImpersonating] = useState(false);
  const [createdTenant, setCreatedTenant] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [defaults, setDefaults] = useState({ shifts: [], ranks: [], apparatus_types: [] });
  
  // Form state
  const [formData, setFormData] = useState({
    // Basic Info
    name: '',
    subdomain: '',
    admin_email: '',
    admin_name: 'Admin User',
    admin_payroll: '100001',
    
    // Template
    template: 'small',
    copy_from_tenant_id: null,
    
    // Structure (customizable)
    shifts: ['A', 'B', 'C'],
    shift_preset: '48_96',
    shift_cycle: '',
    shift_anchor_date: new Date().toISOString().slice(0, 10),
    shift_anchor_shift: 'A',
    battalions: [],
    stations: [],
    apparatus_types: ['Engine', 'Medic', 'Ladder', 'Rescue'],
    ranks: [],

    // Feature switches
    preset: 'career',
    features: {},
  });
  const [featureCatalog, setFeatureCatalog] = useState({ catalog: [], presets: {} });

  // Fetch templates on mount
  useEffect(() => {
    if (isOpen) {
      fetchTemplates();
    }
  }, [isOpen]);

  // Apply template when selected
  useEffect(() => {
    if (formData.template && formData.template !== 'copy' && templates.length > 0) {
      applyTemplate(formData.template);
    }
  }, [formData.template]);

  const fetchTemplates = async () => {
    try {
      api.get('/tenants/features/catalog').then(r => {
        setFeatureCatalog(r.data);
        setFormData(prev => ({ ...prev, features: { ...r.data.presets.career.features } }));
      }).catch(() => {});
      const response = await api.get('/tenants/templates');
      setTemplates(response.data.templates);
      setDefaults(response.data.defaults);
      setFormData(prev => ({
        ...prev,
        shifts: response.data.defaults.shifts,
        ranks: response.data.defaults.ranks,
        apparatus_types: response.data.defaults.apparatus_types.map(a => a.name)
      }));
    } catch (error) {
      console.error('Failed to fetch templates:', error);
    }
  };

  const applyTemplate = async (templateId) => {
    if (templateId === 'blank') {
      setFormData(prev => ({
        ...prev,
        battalions: [],
        stations: []
      }));
      return;
    }

    try {
      const response = await api.get(`/tenants/templates/${templateId}`);
      const template = response.data;
      
      setFormData(prev => ({
        ...prev,
        battalions: template.battalions || [],
        stations: template.stations || []
      }));
    } catch (error) {
      console.error('Failed to apply template:', error);
    }
  };

  const copyFromTenant = async (tenantId) => {
    try {
      const response = await api.get(`/tenants/copy-source/${tenantId}`);
      const source = response.data;
      
      setFormData(prev => ({
        ...prev,
        battalions: source.battalions || [],
        stations: source.stations || []
      }));
    } catch (error) {
      toast.error('Failed to load tenant configuration');
    }
  };

  const handleNext = () => {
    // Validate current step
    if (currentStep === 0) {
      if (!formData.name || !formData.subdomain || !formData.admin_email) {
        toast.error('Please fill in all required fields');
        return;
      }
      // Validate subdomain format
      if (!/^[a-z0-9-]+$/.test(formData.subdomain.toLowerCase())) {
        toast.error('Subdomain can only contain lowercase letters, numbers, and hyphens');
        return;
      }
    }
    
    setCurrentStep(prev => Math.min(prev + 1, STEPS.length - 1));
  };

  const handleBack = () => {
    setCurrentStep(prev => Math.max(prev - 1, 0));
  };

  const handleSubmit = async () => {
    setLoading(true);
    try {
      const response = await api.post('/tenants/onboard', {
        name: formData.name,
        subdomain: formData.subdomain.toLowerCase(),
        admin_email: formData.admin_email,
        admin_name: formData.admin_name,
        admin_payroll: formData.admin_payroll,
        template: formData.template,
        copy_from_tenant_id: formData.copy_from_tenant_id,
        shifts: formData.shifts,
        shift_preset: formData.shift_preset,
        shift_cycle: formData.shift_preset === 'custom' ? formData.shift_cycle.split(/[,\s]+/).map(x => x.trim().toUpperCase()).filter(Boolean) : undefined,
        shift_anchor_date: formData.shift_anchor_date,
        shift_anchor_shift: formData.shift_anchor_shift,
        battalions: formData.battalions,
        stations: formData.stations,
        apparatus_types: formData.apparatus_types,
        ranks: formData.ranks,
        preset: formData.preset,
        features: formData.features
      });
      
      // Store created tenant data and move to success step
      setCreatedTenant(response.data);
      setCurrentStep(STEPS.length - 1); // Move to success step
      toast.success(`Tenant "${formData.name} BC Staffing" created successfully!`);
      onSuccess?.(response.data);
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to create tenant');
    } finally {
      setLoading(false);
    }
  };

  const handlePreviewAsAdmin = async () => {
    if (!createdTenant) return;
    
    setImpersonating(true);
    try {
      const tenantId = createdTenant.tenant.id;
      const response = await api.post(`/tenants/${tenantId}/impersonate?mode=full`);
      
      // Store impersonation data in localStorage
      localStorage.setItem('impersonation', JSON.stringify({
        token: response.data.access_token,
        tenant_id: tenantId,
        tenant_name: createdTenant.tenant.name,
        mode: 'full',
        original_user: response.data.impersonation.original_user
      }));
      
      // Update auth context with new token
      localStorage.setItem('token', response.data.access_token);
      
      toast.success(`Now previewing as ${createdTenant.tenant.name} admin`);
      handleClose();
      
      // Navigate to dashboard and reload to apply new token
      window.location.href = '/';
    } catch (error) {
      toast.error('Failed to start preview. Please try again.');
      console.error('Impersonation error:', error);
    } finally {
      setImpersonating(false);
    }
  };

  const handleClose = () => {
    setCurrentStep(0);
    setCreatedTenant(null);
    setFormData({
      name: '',
      subdomain: '',
      admin_email: '',
      admin_name: 'Admin User',
      admin_payroll: '100001',
      template: 'small',
      copy_from_tenant_id: null,
      shifts: ['A', 'B', 'C'],
      battalions: [],
      stations: [],
      apparatus_types: ['Engine', 'Medic', 'Ladder', 'Rescue'],
      ranks: [],
    });
    onClose();
  };

  const addBattalion = () => {
    const nextNum = formData.battalions.length > 0 
      ? String(parseInt(formData.battalions[formData.battalions.length - 1].number) + 10)
      : '8100';
    setFormData(prev => ({
      ...prev,
      battalions: [...prev.battalions, { number: nextNum, name: `Battalion ${nextNum}` }]
    }));
  };

  const removeBattalion = (index) => {
    setFormData(prev => ({
      ...prev,
      battalions: prev.battalions.filter((_, i) => i !== index)
    }));
  };

  const updateBattalion = (index, field, value) => {
    setFormData(prev => ({
      ...prev,
      battalions: prev.battalions.map((b, i) => i === index ? { ...b, [field]: value } : b)
    }));
  };

  const addStation = () => {
    const nextNum = formData.stations.length > 0 
      ? String(parseInt(formData.stations[formData.stations.length - 1].number) + 1)
      : '10';
    const defaultBattalion = formData.battalions.length > 0 ? formData.battalions[0].number : '';
    setFormData(prev => ({
      ...prev,
      stations: [...prev.stations, { 
        number: nextNum, 
        name: `Station ${nextNum}`, 
        battalion: defaultBattalion,
        min_staffing: 4
      }]
    }));
  };

  const removeStation = (index) => {
    setFormData(prev => ({
      ...prev,
      stations: prev.stations.filter((_, i) => i !== index)
    }));
  };

  const updateStation = (index, field, value) => {
    setFormData(prev => ({
      ...prev,
      stations: prev.stations.map((s, i) => i === index ? { ...s, [field]: value } : s)
    }));
  };

  // Render step content
  const renderStepContent = () => {
    switch (currentStep) {
      case 0: // Basic Info
        return (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Fire Department Name *</Label>
              <Input
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="e.g., Lakewood County"
                data-testid="onboard-name-input"
              />
              <p className="text-xs text-muted-foreground">
                Will appear as: <span className="font-medium">{formData.name || '[Name]'} BC Staffing</span>
              </p>
            </div>

            <div className="space-y-2">
              <Label>Subdomain *</Label>
              <div className="flex items-center gap-2">
                <Input
                  value={formData.subdomain}
                  onChange={(e) => setFormData({ ...formData, subdomain: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })}
                  placeholder="lakewood"
                  className="flex-1"
                  data-testid="onboard-subdomain-input"
                />
                <span className="text-sm text-muted-foreground">.bcstaffing.com</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Admin Name *</Label>
                <Input
                  value={formData.admin_name}
                  onChange={(e) => setFormData({ ...formData, admin_name: e.target.value })}
                  placeholder="Admin User"
                />
              </div>
              <div className="space-y-2">
                <Label>Admin Payroll # *</Label>
                <Input
                  value={formData.admin_payroll}
                  onChange={(e) => setFormData({ ...formData, admin_payroll: e.target.value })}
                  placeholder="100001"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Admin Email *</Label>
              <Input
                type="email"
                value={formData.admin_email}
                onChange={(e) => setFormData({ ...formData, admin_email: e.target.value })}
                placeholder="admin@department.gov"
                data-testid="onboard-email-input"
              />
            </div>
          </div>
        );

      case 1: // Template Selection
        return (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Choose a starting point for your department configuration. You can customize everything in the next step.
            </p>

            <div className="grid grid-cols-2 gap-4">
              {templates.map((template) => (
                <div
                  key={template.id}
                  className={`p-4 border rounded-lg cursor-pointer transition-all ${
                    formData.template === template.id
                      ? 'border-primary bg-primary/5 ring-2 ring-primary'
                      : 'hover:border-primary/50'
                  }`}
                  onClick={() => {
                    setFormData({ ...formData, template: template.id, copy_from_tenant_id: null });
                  }}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-medium">{template.name}</span>
                    {formData.template === template.id && (
                      <Check className="h-4 w-4 text-primary" />
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground mb-2">{template.description}</p>
                  {template.station_count > 0 && (
                    <div className="flex gap-2">
                      <Badge variant="secondary">{template.battalion_count} battalions</Badge>
                      <Badge variant="secondary">{template.station_count} stations</Badge>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {existingTenants.length > 0 && (
              <div className="pt-4 border-t">
                <div
                  className={`p-4 border rounded-lg cursor-pointer transition-all ${
                    formData.template === 'copy'
                      ? 'border-primary bg-primary/5 ring-2 ring-primary'
                      : 'hover:border-primary/50'
                  }`}
                  onClick={() => setFormData({ ...formData, template: 'copy' })}
                >
                  <div className="flex items-center gap-2 mb-2">
                    <Copy className="h-4 w-4" />
                    <span className="font-medium">Copy from Existing Tenant</span>
                    {formData.template === 'copy' && (
                      <Check className="h-4 w-4 text-primary ml-auto" />
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Clone the structure from another fire department
                  </p>
                </div>

                {formData.template === 'copy' && (
                  <div className="mt-4">
                    <Label>Select Tenant to Copy</Label>
                    <Select
                      value={formData.copy_from_tenant_id || ''}
                      onValueChange={(value) => {
                        setFormData({ ...formData, copy_from_tenant_id: value });
                        copyFromTenant(value);
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select a tenant..." />
                      </SelectTrigger>
                      <SelectContent>
                        {existingTenants.map((tenant) => (
                          <SelectItem key={tenant.id} value={tenant.id}>
                            {tenant.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
            )}
          </div>
        );

      case 2: // Structure Customization
        return (
          <div className="space-y-6 max-h-[50vh] overflow-y-auto pr-2">
            {/* Shifts */}
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Settings className="h-4 w-4" />
                Shift Schedule
              </Label>
              <div className="grid gap-2 sm:grid-cols-2">
                <Select value={formData.shift_preset} onValueChange={(v) => setFormData(prev => ({ ...prev, shift_preset: v, shifts: shiftLettersFor(v, prev.shift_cycle) }))}>
                  <SelectTrigger data-testid="onboard-shift-preset"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(SHIFT_PRESETS).map(([k, p]) => <SelectItem key={k} value={k}>{p.label} — {p.description}</SelectItem>)}
                  </SelectContent>
                </Select>
                {formData.shift_preset === 'custom' && (
                  <Input value={formData.shift_cycle} onChange={(e) => setFormData(prev => ({ ...prev, shift_cycle: e.target.value, shifts: shiftLettersFor('custom', e.target.value) }))} placeholder="A,A,B,B,C,C (one letter per day)" className="font-mono uppercase" data-testid="onboard-shift-cycle" />
                )}
                <div className="flex items-center gap-2">
                  <Select value={formData.shift_anchor_shift} onValueChange={(v) => setFormData(prev => ({ ...prev, shift_anchor_shift: v }))}>
                    <SelectTrigger className="w-28" data-testid="onboard-shift-anchor-shift"><SelectValue /></SelectTrigger>
                    <SelectContent>{formData.shifts.map(s => <SelectItem key={s} value={s}>{s} Shift</SelectItem>)}</SelectContent>
                  </Select>
                  <span className="text-xs text-muted-foreground whitespace-nowrap">on duty (Day 1) on</span>
                  <Input type="date" value={formData.shift_anchor_date} onChange={(e) => setFormData(prev => ({ ...prev, shift_anchor_date: e.target.value }))} data-testid="onboard-shift-anchor-date" />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">Shifts {formData.shifts.join(', ')}. Colors, paydays and later pattern changes live in the tenant's Shift schedule dialog.</p>
            </div>

            {/* Battalions */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="flex items-center gap-2">
                  <Users className="h-4 w-4" />
                  Battalions ({formData.battalions.length})
                </Label>
                <Button variant="outline" size="sm" onClick={addBattalion}>
                  <Plus className="h-4 w-4 mr-1" /> Add
                </Button>
              </div>
              {formData.battalions.length > 0 ? (
                <div className="border rounded-lg">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Number</TableHead>
                        <TableHead>Name</TableHead>
                        <TableHead className="w-10"></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {formData.battalions.map((bat, index) => (
                        <TableRow key={index}>
                          <TableCell>
                            <Input
                              value={bat.number}
                              onChange={(e) => updateBattalion(index, 'number', e.target.value)}
                              className="w-24"
                            />
                          </TableCell>
                          <TableCell>
                            <Input
                              value={bat.name}
                              onChange={(e) => updateBattalion(index, 'name', e.target.value)}
                            />
                          </TableCell>
                          <TableCell>
                            <Button 
                              variant="ghost" 
                              size="sm" 
                              onClick={() => removeBattalion(index)}
                              className="text-destructive"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground py-4 text-center border rounded-lg">
                  No battalions configured. Click &quot;Add&quot; to create one.
                </p>
              )}
            </div>

            {/* Stations */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="flex items-center gap-2">
                  <Building className="h-4 w-4" />
                  Stations ({formData.stations.length})
                </Label>
                <Button variant="outline" size="sm" onClick={addStation} disabled={formData.battalions.length === 0}>
                  <Plus className="h-4 w-4 mr-1" /> Add
                </Button>
              </div>
              {formData.stations.length > 0 ? (
                <div className="border rounded-lg">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Station #</TableHead>
                        <TableHead>Name</TableHead>
                        <TableHead>Battalion</TableHead>
                        <TableHead>Min Staff</TableHead>
                        <TableHead className="w-10"></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {formData.stations.map((sta, index) => (
                        <TableRow key={index}>
                          <TableCell>
                            <Input
                              value={sta.number}
                              onChange={(e) => updateStation(index, 'number', e.target.value)}
                              className="w-20"
                            />
                          </TableCell>
                          <TableCell>
                            <Input
                              value={sta.name}
                              onChange={(e) => updateStation(index, 'name', e.target.value)}
                            />
                          </TableCell>
                          <TableCell>
                            <Select
                              value={sta.battalion}
                              onValueChange={(value) => updateStation(index, 'battalion', value)}
                            >
                              <SelectTrigger className="w-28">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {formData.battalions.map((bat) => (
                                  <SelectItem key={bat.number} value={bat.number}>
                                    {bat.number}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              value={sta.min_staffing}
                              onChange={(e) => updateStation(index, 'min_staffing', parseInt(e.target.value) || 0)}
                              className="w-16"
                            />
                          </TableCell>
                          <TableCell>
                            <Button 
                              variant="ghost" 
                              size="sm" 
                              onClick={() => removeStation(index)}
                              className="text-destructive"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground py-4 text-center border rounded-lg">
                  {formData.battalions.length === 0 
                    ? 'Add at least one battalion first'
                    : 'No stations configured. Click "Add" to create one.'}
                </p>
              )}
            </div>

            {/* Apparatus Types */}
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Truck className="h-4 w-4" />
                Apparatus Types
              </Label>
              <div className="flex flex-wrap gap-2">
                {defaults.apparatus_types?.map((type) => (
                  <label key={type.name} className="flex items-center gap-2 cursor-pointer">
                    <Checkbox
                      checked={formData.apparatus_types.includes(type.name)}
                      onCheckedChange={(checked) => {
                        setFormData(prev => ({
                          ...prev,
                          apparatus_types: checked 
                            ? [...prev.apparatus_types, type.name]
                            : prev.apparatus_types.filter(t => t !== type.name)
                        }));
                      }}
                    />
                    <span>{type.name}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        );

      case 3: // Features
        return (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">Pick a department preset, then fine-tune. Only a super admin can change these later.</p>
            <FeatureSwitches catalog={featureCatalog.catalog} presets={featureCatalog.presets} value={formData.features}
              onChange={(v) => setFormData(prev => ({ ...prev, features: v, preset: Object.entries(featureCatalog.presets).find(([, p]) => JSON.stringify(p.features) === JSON.stringify(v))?.[0] || 'custom' }))} idPrefix="onboard-feat" />
          </div>
        );

      case 4: // Review
        return (
          <div className="space-y-4">
            <div className="p-4 bg-muted rounded-lg">
              <h3 className="font-semibold text-lg mb-4">{formData.name} BC Staffing</h3>
              
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="text-muted-foreground">Subdomain:</span>
                  <p className="font-medium">{formData.subdomain}.bcstaffing.com</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Admin:</span>
                  <p className="font-medium">{formData.admin_name}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Admin Email:</span>
                  <p className="font-medium">{formData.admin_email}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Admin Payroll #:</span>
                  <p className="font-medium">{formData.admin_payroll}</p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-2xl">{formData.shifts.length}</CardTitle>
                  <CardDescription>Shifts ({formData.shifts.join(', ')})</CardDescription>
                </CardHeader>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-2xl">{formData.battalions.length}</CardTitle>
                  <CardDescription>Battalions</CardDescription>
                </CardHeader>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-2xl">{formData.stations.length}</CardTitle>
                  <CardDescription>Stations</CardDescription>
                </CardHeader>
              </Card>
            </div>

            {formData.battalions.length > 0 && (
              <div>
                <h4 className="font-medium mb-2">Battalions</h4>
                <div className="flex flex-wrap gap-2">
                  {formData.battalions.map((bat) => (
                    <Badge key={bat.number} variant="secondary">{bat.name}</Badge>
                  ))}
                </div>
              </div>
            )}

            {formData.stations.length > 0 && (
              <div>
                <h4 className="font-medium mb-2">Stations</h4>
                <div className="flex flex-wrap gap-2">
                  {formData.stations.map((sta) => (
                    <Badge key={sta.number} variant="outline">
                      Station {sta.number} ({sta.battalion})
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            <div>
              <h4 className="font-medium mb-2">Features switched off</h4>
              <div className="flex flex-wrap gap-2" data-testid="review-features-off">
                {featureCatalog.catalog.filter(c => formData.features[c.key] === false).map(c => <Badge key={c.key} variant="destructive">{c.label}</Badge>)}
                {featureCatalog.catalog.every(c => formData.features[c.key] !== false) && <span className="text-sm text-muted-foreground">None — everything on</span>}
              </div>
            </div>

            <div className="p-3 bg-yellow-500/10 border border-yellow-500/20 rounded-lg">
              <p className="text-sm">
                <strong>Admin Credentials:</strong> The admin user will be created with payroll number <code className="bg-muted px-1 rounded">{formData.admin_payroll}</code> and temporary password <code className="bg-muted px-1 rounded">changeme123</code>. They will be required to change their password on first login.
              </p>
            </div>
          </div>
        );

      case 5: // Success
        return (
          <div className="space-y-6 text-center py-4">
            <div className="flex justify-center">
              <div className="w-20 h-20 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
                <CheckCircle2 className="h-10 w-10 text-green-600 dark:text-green-400" />
              </div>
            </div>
            
            <div>
              <h3 className="text-2xl font-bold text-green-600 dark:text-green-400">
                Tenant Created Successfully!
              </h3>
              <p className="text-muted-foreground mt-2">
                {createdTenant?.tenant?.name} is now ready to use.
              </p>
            </div>

            {createdTenant && (
              <div className="space-y-4 text-left">
                {/* Summary Stats */}
                <div className="grid grid-cols-3 gap-4">
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-2xl text-center">{createdTenant.created?.battalions || 0}</CardTitle>
                      <CardDescription className="text-center">Battalions</CardDescription>
                    </CardHeader>
                  </Card>
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-2xl text-center">{createdTenant.created?.stations || 0}</CardTitle>
                      <CardDescription className="text-center">Stations</CardDescription>
                    </CardHeader>
                  </Card>
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-2xl text-center">1</CardTitle>
                      <CardDescription className="text-center">Admin User</CardDescription>
                    </CardHeader>
                  </Card>
                </div>

                {/* Admin Credentials */}
                <div className="p-4 bg-muted rounded-lg">
                  <div className="flex items-center gap-2 mb-3">
                    <Key className="h-5 w-5 text-primary" />
                    <h4 className="font-semibold">Admin Login Credentials</h4>
                  </div>
                  <div className="grid grid-cols-2 gap-4 text-sm">
                    <div>
                      <span className="text-muted-foreground">Payroll Number:</span>
                      <p className="font-mono font-medium">{createdTenant.admin_credentials?.payroll_number}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Temporary Password:</span>
                      <p className="font-mono font-medium">{createdTenant.admin_credentials?.temporary_password}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Email:</span>
                      <p className="font-medium">{createdTenant.tenant?.admin_email}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Subdomain:</span>
                      <p className="font-medium">{createdTenant.tenant?.subdomain}.bcstaffing.com</p>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground mt-3">
                    * Admin will be required to change password on first login
                  </p>
                </div>

                {/* Preview as Admin Option */}
                <div className="p-4 bg-primary/5 border border-primary/20 rounded-lg">
                  <div className="flex items-center gap-2 mb-2">
                    <Eye className="h-5 w-5 text-primary" />
                    <h4 className="font-semibold">Preview the New Tenant</h4>
                  </div>
                  <p className="text-sm text-muted-foreground mb-4">
                    Want to verify the setup before handing off credentials? Preview the tenant as their admin to see exactly what they&apos;ll experience.
                  </p>
                  <Button 
                    onClick={handlePreviewAsAdmin} 
                    disabled={impersonating}
                    className="w-full"
                    data-testid="preview-as-admin-btn"
                  >
                    {impersonating ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        Starting Preview...
                      </>
                    ) : (
                      <>
                        <ExternalLink className="h-4 w-4 mr-2" />
                        Preview as Admin
                      </>
                    )}
                  </Button>
                </div>
              </div>
            )}
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleClose}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto" data-testid="tenant-onboarding-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Building2 className="h-5 w-5" />
            Create New Tenant
          </DialogTitle>
          <DialogDescription>
            Set up a new fire department on BC Staffing
          </DialogDescription>
        </DialogHeader>

        {/* Progress Steps - Hide on success */}
        {currentStep < STEPS.length - 1 && (
          <div className="flex items-center justify-between mb-6">
            {STEPS.slice(0, -1).map((step, index) => {
              const Icon = step.icon;
              const isActive = index === currentStep;
              const isCompleted = index < currentStep;
              
              return (
                <div key={step.id} className="flex items-center">
                  <div className={`flex items-center gap-2 ${
                    isActive ? 'text-primary' : isCompleted ? 'text-green-600' : 'text-muted-foreground'
                  }`}>
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center ${
                      isActive ? 'bg-primary text-primary-foreground' : 
                      isCompleted ? 'bg-green-600 text-white' : 'bg-muted'
                    }`}>
                      {isCompleted ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
                    </div>
                    <span className="text-sm font-medium hidden sm:inline">{step.title}</span>
                  </div>
                  {index < STEPS.length - 2 && (
                    <ChevronRight className="h-4 w-4 mx-2 text-muted-foreground" />
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Step Content */}
        <div className="min-h-[300px]">
          {renderStepContent()}
        </div>

        {/* Navigation Buttons */}
        <div className="flex justify-between pt-4 border-t">
          {currentStep === STEPS.length - 1 ? (
            // Success step - only show Done button
            <>
              <div></div>
              <Button onClick={handleClose} data-testid="wizard-done-btn">
                <Check className="h-4 w-4 mr-1" />
                Done
              </Button>
            </>
          ) : (
            // Normal navigation
            <>
              <Button
                variant="outline"
                onClick={currentStep === 0 ? handleClose : handleBack}
              >
                {currentStep === 0 ? 'Cancel' : (
                  <>
                    <ChevronLeft className="h-4 w-4 mr-1" />
                    Back
                  </>
                )}
              </Button>

              {currentStep < STEPS.length - 2 ? (
                <Button onClick={handleNext}>
                  Next
                  <ChevronRight className="h-4 w-4 ml-1" />
                </Button>
              ) : (
                <Button onClick={handleSubmit} disabled={loading}>
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Creating...
                    </>
                  ) : (
                    <>
                      <Check className="h-4 w-4 mr-1" />
                      Create Tenant
                    </>
                  )}
                </Button>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default TenantOnboardingWizard;
