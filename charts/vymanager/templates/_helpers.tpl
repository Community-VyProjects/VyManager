{{- define "vymanager.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "vymanager.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{- define "vymanager.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "vymanager.labels" -}}
helm.sh/chart: {{ include "vymanager.chart" . }}
app.kubernetes.io/name: {{ include "vymanager.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{- define "vymanager.selectorLabels" -}}
app.kubernetes.io/name: {{ include "vymanager.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{- define "vymanager.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}
{{- default (include "vymanager.fullname" .) .Values.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.serviceAccount.name }}
{{- end }}
{{- end }}

{{/*
An empty image tag means the release this chart belongs to. Release images
are published as v<version>, so Chart.AppVersion gets the v prefix.
*/}}
{{- define "vymanager.appVersionTag" -}}
{{- printf "v%s" (trimPrefix "v" (required "Chart.yaml appVersion is required" .Chart.AppVersion)) }}
{{- end }}

{{- define "vymanager.frontendTag" -}}
{{- default (include "vymanager.appVersionTag" .) .Values.frontend.image.tag }}
{{- end }}

{{- define "vymanager.backendTag" -}}
{{- default (include "vymanager.appVersionTag" .) .Values.backend.image.tag }}
{{- end }}

{{- define "vymanager.frontendImage" -}}
{{- printf "%s:%s" .Values.frontend.image.repository (include "vymanager.frontendTag" .) }}
{{- end }}

{{- define "vymanager.backendImage" -}}
{{- printf "%s:%s" .Values.backend.image.repository (include "vymanager.backendTag" .) }}
{{- end }}

{{- define "vymanager.migrationImage" -}}
{{- $repository := default .Values.frontend.image.repository .Values.migrations.image.repository -}}
{{- $tag := default (include "vymanager.frontendTag" .) .Values.migrations.image.tag -}}
{{- printf "%s:%s" $repository $tag }}
{{- end }}

{{- define "vymanager.pullPolicyFor" -}}
{{- $tag := .tag -}}
{{- $policy := required "image pullPolicy is required" .policy -}}
{{- $pinned := regexMatch "^(v|V)?[0-9]+\\.[0-9]+" $tag -}}
{{- if and (not $pinned) (ne $policy "Never") -}}
Always
{{- else -}}
{{- $policy -}}
{{- end -}}
{{- end }}

{{- define "vymanager.migrationPullPolicy" -}}
{{- $tag := default (include "vymanager.frontendTag" .) .Values.migrations.image.tag -}}
{{- $policy := default .Values.frontend.image.pullPolicy .Values.migrations.image.pullPolicy -}}
{{- include "vymanager.pullPolicyFor" (dict "tag" $tag "policy" $policy) }}
{{- end }}

